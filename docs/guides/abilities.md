# Proficiencies and class powers

The system's own `ability` item, given a real model: several throws instead of
one, targets that scale with level or rank, and selections that light up the
matching proficiency pills.

![](../releases/v3.0.0/ability-sheet.png)

*An ability item's sheet, with its rolls and mechanics.*

## The sheet

Open any **ability** item (Items sidebar, or a character's Abilities tab).
Beyond core's fields it carries two tabs:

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
  load. Equip heavier armour and the bonus leaves; take it off and it returns;
- **at the roll** — narrower than any sheet field (one kind of foe, one
  activity), so nothing is written;
- **situational** — the sheet cannot tell when it applies; add it by hand
  when it does. The row shows when, in your book's own words where the import
  read them, or as a short label naming the kind of condition (*by method*,
  *while leading*) with the page to read;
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
recipe checked against the page. It still applies; check it against your
book. On the character's Stats tab, hover a modifier's figure to see every
ability that went into it, which ones are unverified, and which were left out
and why.

Two copies of one ability count once. Two abilities that grant the same
capability, or that say they do not stack, give only the larger bonus;
everything else adds.

**Your own Active Effect wins.** If you give the ability an Active Effect
that writes the same field (**+ New Effect** under *Effects*, for example key
`system.ac.mod`, type **Add**), the imported row stands aside, so the bonus is
never counted twice. Disable your effect and the imported row applies again.

**Quick effects** make that effect for you. On the character's own copy of
the ability, a modifier row that writes a sheet field has a **Start** button:
it adds an Active Effect carrying the row's figure for the character's level.
A situational, conditional or roll-scoped row's effect is created turned off,
so nothing changes until you turn it on under *Effects* while the
circumstance holds; an applied row's is created on and takes the row's place.
The row then shows *effect on*, *effect off*, or *effect stale* after a level
change, with **Refresh** to rewrite the figure (whether it is on is kept).

Monsters' abilities are not applied.

**Correcting a row.** On a GM seat each imported row has a **pencil**, which
opens it in its own window, and a **trash**, which deletes it after asking;
**Add a row** under the list puts a new one at the bottom and opens it. Edits
save as you make them. A player's seat shows the rows without these controls.
**Repair in place** (the *Reimport One Shelf (GM)* macro in **Compendium
Packs → ACKS II — Extras → Macros → ACKS Extras Macros → Import from your
books**, or **Settings tab → Game Settings → ACKS II — Extras → Manage
imports**, its **Rebuild** tab) reads every row from your book again, so a row
you changed returns to what the page prints the next time the ability is
repaired.

**Armour Training** raises the armour rungs on the character's Stats tab by
its row's step for each rank, read from your book. Under the rungs, each
armour-training ability shows what it adds, and hovering it names the step and
the rank. An Armour Training made by hand, or imported without its book, shows
no figure and adds nothing; give it a Modifies row with Domain
*Armor* and the step in Value to make it count.

**Update Abilities**, a button at the top of the Items sidebar on a GM seat
beside *Browse…*, *Import Abilities* and *Prune*, rewrites every ability in the world — loose
items and the copies on characters — against the current import. An ability
with no import id is matched by name and adopted. It also fills each imported
throw's time and who throws it from your Revised Rulebook; a world whose
abilities were imported earlier runs it once to pick the figures up.

On the character sheet the ability list files itself, so a long proficiency list
is not one scroll.

To add a proficiency by hand, open the character sheet's **Abilities** tab and
press **Class proficiency** or **General proficiency**. Where the world has
imported proficiencies, a window offers the character class's own list (or the
general list); pick one and press **Add**, or press **Blank** to make an empty
one and fill it in on its own sheet. A character with no class bound gets the
blank straight away from **Class proficiency**. The new proficiency is created
as a class or a general one to match the button you pressed.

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

The **Rolls** tab is a list you edit like an inventory:

- **Add a throw** puts a new one at the bottom and opens it.
- The **pencil** on a row opens that throw; the **trash** deletes it, after
  asking.
- The row itself is still the roll button.

The window that opens holds everything about that one throw — what it is called,
what it rolls, whether the result must reach the target or stay under it, and
when it applies, who sees the result (*Who Sees the Result*: as the ability's
Blind roll says, Everyone or The Judges) and the time it takes (*Time Taken*,
printed as a line on the chat card; rolling never moves the world clock). A
throw set to The Judges posts its result to the Judges alone and announces who
tried it. Changes save as you make them; there is no Save button.

![](../releases/v3.3.0/ability-roll-editor.png)

*One throw's window: what it is called, what it rolls, whether the result must
reach the target, and what it is read against — with the line at the foot
working the answer out for the character holding it.*

**Read At** is the thing to get right. Most throws are read against class level;
the proficiencies the books rate by how many times they were taken — Animal
Husbandry, Naturalism — are read against **rank**. The line at the bottom of the
window shows what the throw comes to for the character holding it, which is the
quickest way to check you typed the table the way the page prints it.

## A throw against an ability score

Some throws are written against a character's own score rather than a flat
number. Pick the score in **Score modifier**, and — where the throw wants a
multiple of the modifier rather than the modifier itself — say how many times
it counts in the box beside it. Leave it at 1 for the plain case.

![](../releases/v5.5.0/abilities-score.png)

*A throw taking four times the character's Wisdom modifier. The preview at the
foot of the editor shows the target it produces and names the term inside it.*

The modifier is folded into the target, so the same throw reads 4+ for one
character and 6+ for another. Every surface that shows the throw names the
term as well as the number — the editor's preview, and the chat card when it
is rolled — because a target that moved with no visible cause reads as a typo.
A throw that must match a number **exactly** takes no modifier at all: the
score is still shown, said plainly to be unapplied.

## Level tables

Set **Target** to *Breakpoints* and the window grows a table. Add one step for
each point where the printed number changes — a step holds from where it starts
until the next one begins, so a throw whose target changes at the second rank
and again at the third is three steps, not one per level.

The table belongs to that throw.

*Per Level* is the shape for a target that moves by a fixed amount each level
rather than in steps; a target that gets easier moves **down**, so write the
change negative. *Progression* is for a throw the book rates off another
class's table: pick the class and which of its tables, then the fraction of the
character's level to read it at (leave the boxes blank for the whole level).
The sheet shows the progression it follows.

![](../releases/v4.8.0/abilities-ladder-picker.png)

*A progression throw naming a ladder the class publishes, beside the
attack-throw default.*

**An ability with no roll shows itself instead of rolling.** A proficiency
that makes no throw posts its card, not a d20.

**To announce one at the table**, press the **eye** on its row in the character
sheet's *Abilities* tab: the ability's card goes to chat with its description,
which is how a power that grants a bonus rather than a throw is put in front of
everyone. Dragged to the hotbar, the same ability posts the same card. The card
announces it; a bonus the power grants reaches the sheet through its modifier
rows or an Active Effect (see **Mechanics** above).

## What a throw looks like in chat

A proficiency throw posts on the same card the system uses for every other roll:
the ability's name in the banner, its image beside it, and the verdict with the
target it was read against — `Success (14+)`. If the book puts a condition on the
throw, it sits under the result, in the book's words or as a label with its page,
so the table can see what the roll assumed. A throw on a shared compendium item says so
instead of scoring itself, because there is no character to read its ladder
against.

![](../releases/v3.7.0/abilities-throw-card.png)

*A throw posted on the system's own card: banner, portrait, condition, verdict.*

Clicking a throw asks first. A small window shows the formula, takes a
situational modifier — a whole number, added to the dice as its own
*Situational* term — and lets you choose who sees the roll, starting from your
chat's own setting. The card then opens with the natural die: *Natural 14 + 2
(Situational) = 16*, so the table can see what the die showed and what was
added. Hold Shift, or whichever key the system's skip-dialog setting names, to
roll at once. An ability marked blind always rolls blind, and the window says so
instead of asking. On a throw that succeeds low, a positive modifier makes it
harder.

![](../releases/v8.2.0/abilities-roll-dialog.png)

*What a click on a throw asks: a situational modifier and who sees the roll.*

![](../releases/v8.2.0/abilities-roll-card.png)

*The card it posts: the natural die, what was added and the total, above the
dice.*

## Selections

Some proficiencies are not finished until you say WHICH: Weapon Focus names a
weapon group, Fighting Style Specialization a style, Combat Trickery a
manoeuvre, Art/Craft a discipline. On the ability's Mechanics tab, those
abilities show a *Selections* box per printed choice, and ticking one is guaranteed to light the matching proficiency pill —
the keys are the same ones the profile strips match on, so a pick you tick is a
pick the rules actually read.

![](../releases/v3.9.0/combat-trickery.png)

*A proficiency's Mechanics tab: classification, the selections a grant reads,
and its Active Effects.*

**The open families start with no boxes at all.** Art/Craft, Profession, Labor
and Performance offer nothing out of the tin, because what a craft or a
profession can be is a list out of your book and this module ships none of it.
Type the pick into the free-text line under the boxes — that line is also where
a selection goes when you clear the boxes entirely, so it is always available.

**Give them boxes by importing or registering them.** Importing the rules
tables from your Revised Rulebook (**Settings tab → Game Settings → ACKS II —
Extras → Manage imports → Import tab → Run** beside *Importing rules tables…*)
reads the examples each passage prints, and they appear as ticks for everybody
at your table; a pick the passage does not list still goes in the free-text
line. A Judge can also register them by hand:

```js
acksExtras.lib.tables.registerTable(
  { id: "acks.selectionVocab", tables: { profession: { myKey: { label: "…as your book prints it" } } } },
  { priority: 20 },
);
```

The closed families — Weapon Focus, fighting styles, Combat Trickery,
Elementalism — take no additions, because each entry drives a rule the module
resolves and an extra fighting style would be a box that changes nothing.
Martial Training takes its boxes from the martial options your import read,
one per option. Languages are not on this list either: they are documents you
fill slots with, not words you tick.

![](../releases/v4.10.1/abilities-language-slots.png)

*The open slots a character still has, and the tongue one of them bought — a
real language document on the character.*

**Imported characters keep their picks.** A template that names a pick in
words — a fighting style, a weapon group — ticks the matching box rather than
leaving the words sitting in free text where nothing matches them.

**Weapon proficiency offers the whole selection vocabulary.** Beside the
weapon groups sit *Any weapon*, *All missile weapons* and one box per melee
size, so a class trained in every missile weapon and every melee weapon up to
medium size is four ticks, and the Training strip lights every class they
cover. A single weapon is typed by name in the line and stays as typed — "sword"
is the one weapon, "swords" ticks the group — because a box is a whole group
and would widen a restricted list.

**The name follows the pick.** Choosing a selection renames the ability to
carry it — *Weapon Focus* becomes *Weapon Focus (Swords & Daggers)* — so you
never type the parenthesis yourself. Changing the pick rewrites the suffix
instead of adding a second one, and clearing every box takes it off again.

Fighting styles list the ones the combat rules resolve. A style the rules
cannot place would be a choice that grants nothing, so it is not offered.

## Common problems

**A shared world item shows a ladder instead of a number.** It has no owner to
resolve against, so it presents the ladder itself. That is correct.

**My roll target is 0.** An ability whose roll sits at the schema defaults (`1d20`,
target 0) makes no throw — those are field initials, not a throw anyone entered.
