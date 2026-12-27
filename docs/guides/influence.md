# Influence and reactions

A social roll with its whole modifier stack visible before you commit to it —
who is rolling, against whom, in what tone, and exactly what is adding to the
number.

A bribe is paid in the payer's own coin, drawn in the order their sheet
states ([where coin is paid from](character-sheet.md#where-coin-is-paid-from-and-where-it-lands)).
A target who is an actor receives those coins, whoever runs them: where the
roller's seat cannot write to the target, the Judge's seat hands the coin
over. With no target actor, or with no Judge connected to hand it over, the
bribe is paid off-stage and the coin is gone. A payer who cannot cover the
fee is told so, pays nothing, and the bribe is left off the roll: its
modifier is not in the total, and the card carries a note that it was not
paid.

The result card says what was paid — the fee, who paid it, and who received
it where somebody did. A card with no bribe line is a roll on which no coin
moved. Where a bribe fails and the roller has no Bribery proficiency, the
attitude includes the further step it costs, and the card says so. A line names
a bribery charge where one may follow (RR 287).

## Make a roll

On a character's sheet (Actors sidebar tab → the character):

1. Press **Influence**. Pick **Diplomacy** under **Tone**.

   ![](../releases/v11.0.0/influence.png)

   *The Influence window: the tone, and the modifiers it can carry.*

2. Tick **Brandishing a weapon (JJ p. 85)**. Press **Reset to defaults**.
3. Press **Friendly**. Press **Roll**. The chat shows **Diplomacy**.

   ![](../releases/v10.2.0/influence-bribe.png)

   *The card a roll posts: the tone, the dice and the modifiers in force.*

On the system's own sheet the button is **Roll Influence**, in the header. The
**Influence Roller** macro opens the same window ([Macros](#macros)). A place with a market
has an **Influence** button on the People tab of its sheet: it asks which
character is speaking and opens the roller for them, with any slander held at
that place as a row. With the window open, targeting another token moves it to
that token's actor and its own rows; clearing the target leaves it where it is,
and a window opened for a named actor (a hiring candidate, a creature's morale)
stays on that actor. **Reset to defaults** reads the rows of the target it has and drops what
you typed.

The dialog fills in what it can detect: alignment relationship, level gap, age,
relevant proficiencies. Everything else defaults to neutral: `false` for
checks, `0` for values. Modifiers are **auto** (detected from the two actors),
**effect-granted** (an Active Effect's declared default) or **manual**. A
situational modifier is a toggle: the roll is offered, never asserted, and you
decide what is in play.

**The Diplomacy, Intimidation and Seduction pages show your book's figures.**
Each row's figure is read from your Judges Journal when you import the rules
tables ([importing from your books](importer.md)); the page it came from is a
link under the rows. A row whose figure has not been imported is greyed out
and adds nothing to the roll.

**A proficiency is offered only to a character who holds it.** Diplomacy,
Intimidation, Seduction and Mystic Aura draw a box on the hiring and market
assessment pages only for a character holding that proficiency, or a power
standing in for it, at the value on that character's own item. One with no
imported value is a field to type, marked with a book badge.

## Attitudes

An **attitude** item records how somebody feels about somebody else. It lies on
the sheet of the one they feel it about, and its **Whose attitude** socket holds
the one who feels it. Roll results can move it, and the current attitude feeds
later rolls.

The **Relationship modifier** under the attitude ladder is blank until the
tone's attitude table is imported, and its tooltip gives that table's page; once
imported, the tooltip names where the figure came from.

**While near** on the attitude item holds an attitude that lasts only while the
character is by, with what makes it so. A bewitched result fills it in and leaves
the lasting attitude alone (RR 115). The ladder outlines that step.

**Favors** on the same item lists who owes whom, for what and since when. **Favor**
writes one, and **Repaid** crosses it off. The ones still open fill the favors row of
the Influence page (JJ 85), where the figure can be typed over.

An attitude past Neutral that an intimidation roll won is **Held by fear**: a
tick on the attitude item, yours to change. Diplomacy and Seduction then open on
Neutral, and Intimidation on Intimidated or Overawed (JJ 86). When a fight begins
with such a creature and the character who cowed it, a card asks the Judge to
press **Faltering** or **Frightened** where the party started it.

When a creature with fewer Hit Dice than the speaker's level turns friendly, the
Judge's card holds **Offer to hire**, which opens the hiring throw (RR 286).

A result that an unmodified 2 or 12 limited says so on the card (RR 286).

## Effects that grant reactions

Any Active Effect keyed `flags.acks-extras.reaction` contributes, with its own
`situational` / `tone` / `label` flags controlling how it presents.

It is shared with hiring: a reaction effect also feeds henchmen recruitment
throws. The hiring, obedience and loyalty pages also count the employer's
henchmen powers: the obedience page adds morale powers, the hiring page hiring
effects, and the loyalty page loyalty-roll effects. A power held with no
imported value is named in a note on the hiring and obedience pages.

An ability is counted once per page. Where the page already offers a proficiency
as its own checkbox — Diplomacy, Intimidation, Seduction, Mystic Aura, and
Performance on a seduction — that checkbox is the ability's whole contribution,
and its effects add no second row. An ability the page has no checkbox for gets
a row under **Proficiencies & Powers**.

A class power whose effect carries `flags.acks-extras.actsAs`, naming a
proficiency (`diplomacy`, `intimidation`, `seduction`, `mysticAura`), fills that
checkbox under its own name. A character who has the power *and* the
proficiency gets the box once, under the proficiency's name: they are one
capability, and the book does not stack it with itself.

### See a power on an obedience throw

On the roster of Marcus, who holds a power that raises his hirelings' morale:

1. Press **Hireling Obedience** on **Hedda Crane**. You see **Morale score**.

   ![](../releases/v11.4.0/influence-obedience-powers.png)

   *An obedience throw, the employer's power in the morale it opens with.*

## What the surroundings add

Some rows are not yours to type. They come from where the party stands and who
it is dealing with, and they sit read-only under their own heading.

- A quarter's reception comes from the district the party is standing in
  ([streets and quarters](formation.md#streets-and-quarters)).
- **Standing with …** comes from a faction's ledger: whoever controls the
  quarter, on every reaction roll made there, and — when the roller opens with
  a target, named or targeted — the faction being spoken to and any faction the
  other party belongs to, except one that holds them on a membership row the
  Judge hid, which a player is never shown
  ([factions](factions.md#what-standing-does)).
- **Slander here** appears under **From where they
  stand** when the roller is opened for an employer at a place holding slander
  against that employer or their party: its count times the book's per-slander figure, the tooltip
  giving the parts. With that figure not imported the row stays and adds
  nothing; its tooltip is the page. A roll opened from a character sheet names no
  place, so a Judge sees a note per place where that character is slandered,
  **Slandered at** the place, with no number beside it.
- **Legal authority here** is a note with no number beside it. It says the
  speaker belongs to the watch or the noble house that holds this quarter; the
  authority tick is still yours to set.

The social status row fills itself with how many ranks the speaker stands above
the other party, when both have a rank ([status](factions.md#status)).

## Combat morale

A creature's morale roll opens the Combat Morale page in place of the bare
roll: the sheet's *Morale* row on the Rolls tab (not offered on a character that
has a player), or **Roll Morale** on a hired group's entry in the Actors
sidebar. The card lists every modifier by name with its figure, the dice and
the total, and names the result (RR 307).

The lists and the results are your book's. Until the rules tables are imported
each modifier is a field you type into, and the card names no result
([importing from your books](importer.md)).

The page lists the creature's [conditions](character-sheet.md#conditions) under
their own heading. One that changes the roll is a row in the total and on the
card; one whose figure this world has not imported has no row; and one under which the creature makes no morale roll says so.

On the sheet of a monster of yours that is inspired and shaken:

1. Press **Morale**. Type `1` under **Judge's adjustment**.

   ![](../releases/v10.0.0/influence-morale.png)

   *Each condition is a row of its own under the modifiers.*

The skip-dialog key rolls the system's plain roll once; the world setting **Settings
tab → Game Settings → ACKS II — Extras → Automations → Morale and reaction rolls use the modifier page**
does so for every roll when off.

## Badged rows

A row with the warning triangle (*Unverified* on hover) is a mechanic the
importer classified automatically from your book's text, not one checked against
the page. It is offered unticked: a suggestion until you have checked the page.

## Macros

**Influence Roller**, in the *ACKS Extras Macros* compendium, opens the roller
on the selected token's actor, or on your own character when nothing is selected.

## Common problems

**A modifier shows as "undetermined".** A value it needs could not be resolved —
usually a level or scale that is not set on the actor. It is skipped rather than
counted as zero, because an unknown is not a modifier.

**An effect I wrote isn't appearing.** Its change key has to be
`flags.acks-extras.reaction` exactly: membership is not tested by prefix, so a
near-miss contributes nothing.

**Nothing auto-populated.** Both actors need the underlying data (alignment,
level). With one side missing, most `auto` sources have nothing to read.
