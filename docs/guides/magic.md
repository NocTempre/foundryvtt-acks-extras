# Magic

The spell is a document with structure. Every spell — imported from your
book, dragged from a compendium, or made by hand — opens on the ACKS Spell
sheet.

## The spell sheet

**Overview** is the stat line as fields. *Lists* names every list the spell
prints on, each with its magic type and level; a spell on two lists is
offered to both traditions' casters, once. *Type* is the spell type the book
groups it under. *Range* and *Duration* are a shape — a distance, a touch,
the caster alone, a count per caster level, concentration — with the value
and unit the shape needs. *Reversible* marks the spell and *Reversed name*
says what it becomes; a reverse you keep as a document of its own is named
under *Reverse of*, with a link to its pair. Below those the tab holds the
casting time and components, the target, the area, what the spell affects,
its saving throw, and the citation of the page it was read from. A spell that
takes creatures adds *Plus, per step* and *Step, in caster levels* beneath
the target's *Number*, and a *Target range* in feet; a blank one adds nothing,
and a blank range uses the spell's own *Range*. An invocation (a spell listed
under a gnostic tradition) also carries a *Corruption* choice of None,
Creates or Souls, which names the imported multiplier a cast of it uses; blank
reads as None. A spell read by the generic scan and not yet checked against the page carries an
*Unaudited* mark: the printed text is authoritative.

**Description** is the system's own tab: the text, and the level, class,
range, duration and save strings a plain sheet shows. Those strings follow
the fields above — change a shape and the string is rewritten; type one by
hand and it stays until the field beneath it changes.

**Mechanics** holds the effect rows, each edited in a window of its own:
what the row does, whom it applies to, its value flat or per level. A cast
reads the rows: a summoning row calls creatures
([below](#casting-a-summoning-spell)), and the others are rolled and written
onto the targets from the cast card ([Casting](#casting)). A **Light** row also
has *Daylight radius*, *Bright radius* and *Dim radius*, in feet, blank until
you type them from your book: casting the spell puts a light of that reach on
the caster (or on the recipient, where the row names one) for the spell's
duration, and the party sheet's Kit tab lists it. A radius left blank sheds
nothing at that level; hover it to see the page the figure is printed on. The system's Active
Effects sit below them.

![](../releases/v2026.11.29/magic.png)

*An imported spell's Overview tab, scrolled to its Target group: the model, the
Hit Dice cap and floor, what it affects, and the note.*

## Casting

**Slots.** The **Magic** tab (character sheet) shows, under each list the
class casts from, that list's slots at each spell level: the count the class's
imported progression gives at the character's level (RR §V.1, Castings per
Day), named in the count's tooltip.

**Repertoire.** Under a list whose caster chooses a repertoire, each spell
level with slots also reads *Repertoire* with the spells in it against its
places; the tooltip names the slots and the Intellect bonus the places come
from (RR §V.3, Spell Repertoires). More spells than places shows the excess in
the warning colour, and nothing refuses it. The bookmark on a spell's row
(character sheet → **Magic** tab) keeps the spell in the spell book only: the
row reads *Spell book*, the spell leaves the count, and Cast blocks a Player
and warns a Judge. Press it again to put the spell back. A prayerful list
shows no figure and no bookmark.

**Cast** on a spell's row (character sheet → **Magic** tab) opens the cast
window. Its head names the spell, the caster and the caster level, which says
where it came from (the class, a ladder, the creature, or typed by hand); a
reversible spell has a *Form* switch, *As printed* or *Reversed*. *Situational
save modifier* is added to every target's save for this cast. *Targets* lists
the tokens you have targeted, with a count against what the spell takes, each
with its distance and a mark where it stands beyond the spell's range; drop an
actor or token on it, or press *Add my token*, to change the list. Where the
spell has no slot left, is on no list the caster casts from, is kept in the
spell book only, has an attack
throw and several targets, or the caster's conditions stop casting, a Player is
blocked and told why, and a Judge is warned and may cast anyway.

The cast posts a card in chat with a row for each effect row and, for each
target, its save, its result and a state: *Applied*, *Pending*, *Missed*,
*Awaiting throw* or *For the Judge*. **Apply to my targets** writes the rolled
rows onto the tokens you have targeted; **Throw** rolls a spell's attack,
**Save** and **Roll** answer a row that recurs each round, and **Undo** takes
an entry back. A seat writes the targets it owns itself, and the Judge's client
writes the rest, checking the entry against the spell first. Hover a figure on
the card for the roll, the save and each step between the rolled amount and
the hit points written.

A Disfavored caster's divine spell and a Forgetful caster's arcane spell (the
conditions on **Token HUD → Status Effects**) call for a failure throw once the
slot is spent: the card opens with a *Failure throw* row, and a result in the
failing band ends the cast there. The die and the band come from your own book
at import; with none imported no throw is made, and the row's tooltip names the
page. The condition ends when the Judge toggles it off.

**Invocations.** A character whose class casts by gnosis has a Magic tab though
its class sets no spell switch and no pool. The cast window of an invocation
adds an *Invocation* band: the level (up to the tradition's cap, named in its
tooltip), the pace (hasty, regular or methodical), the implement set, dropped
from the inventory, and a situational modifier typed by hand. The card posts
the invocation throw, the marks it wrote and any mishap; the caster's owner has
**Revert** on it and, where wounds are due, **Mortal Wounds**. A figure the
throw needs that is not imported blocks a Player's cast and warns a Judge's.
The casting strip on the Magic tab shows the stigma against its threshold, the
corruption with the wounds due, and the implement sets carried, each stepped by
hand by an owner of the character; **Purify** clears the stigma and posts a
card with an **Undo**. An item's sheet (**Durability** tab) shows its implement
set, with **Reset damage**, and offers **Make an implement set** on gear a
gnostic character holds. The portrait frame darkens in three steps as stigma
nears its threshold.

A spell's target count and reach follow the invocation level and the steps of
caster levels set on its sheet: a token past the count or beyond the target
range blocks a Player's **Apply to my targets** and warns a Judge's.

## Casting a summoning spell

A summoning spell on a character you own asks for the creature and the count
from its own rows, whichever door you cast it from — the system's sheet
button, the character sheet's Magic tab or a hotbar macro. A Player's summons
calls only a creature that Player can open: a creature the seat cannot open is
named by a neutral label, and the Judge gives the Player Observer on it for it
to be cast. You click where
each creature stands and the tokens appear; the cast is spent only after
that, and cancelling spends nothing. The caster carries a record of the
cast, which runs for the spell's imported duration. When the duration ends a
card in chat says how many of its creatures still stand, with a **Dismiss**
button. The character sheet's cast cell (the first cell of the second right-rail column, for a caster) and Magic tab show and dismiss them
too ([character sheet](character-sheet.md#the-band-and-the-rails)).

Where the caster marches inside a party token
([formation guide](formation.md)), the cast window says the creatures join
that party as members and asks for no place: no token is placed, and the
spell's row on the Magic tab counts how many stand. They take the field with
the party when a fight deploys it. A creature whose control ends hostile
leaves the party and stands beside it on the party's scene; one that stays
remains a member, and only a Judge dismisses it.

In a fight that has begun, a cast made when it is not the caster's turn is
declared: the cast window's button reads **Declare**, the slot is spent at
that press, and the creatures are placed when the caster's turn comes. A
declaration lapses when that turn ends without the cast, or when the fight is
deleted, and the slot stays spent. A fight has begun once the Judge has been
asked for the round's declarations, so a caster still listed in a fight left
in the **Combat Tracker** sidebar tab declares every cast until that fight is
ended. This holds for a fight on the scene where the caster's token stands, and
for a fight with no scene; a fight on another scene does not hold the caster.
A Judge's cast window (character sheet → **Magic** tab → **Cast**) at that
moment lists a warning naming the fight that holds the caster and a **Cast
now** button in its footer, between **Cancel** and **Declare**. It casts at
once as a cast no fight holds does: the slot is spent, the card posts and any
creatures are placed, and no declaration is written. A Player has only
**Declare**.

## Importing your spells

Connect your Revised Rulebook (**Manage Imports → Books** tab, opened from
**Settings tab → Game Settings → ACKS II — Extras → Manage imports**, or with
the *Your ACKS Books (this seat)* macro) and run **Import everything** on its
**Import** tab. The macros are in **Compendium Packs → ACKS II — Extras →
Macros → ACKS Extras Macros**, in the *Import from your books* and *Your
Books* folders. To import the spells alone, use the *Spells* shelf of the
**Reimport One Shelf (GM)** macro or of the **Rebuild** tab. One document per
printed entry lands in the imported Items compendium (*ACKS Cookbook —
Item*, under **Compendium Packs → ACKS II — Extras → From your books**), in
its *Spells* folder, and each of the sample rituals with them, the stat line
already on the fields and the text closing on its page. Run it again and
nothing doubles; *Repair in place* reads the entries again over the
documents you hold, keeping the cast counter; a description you wrote stands until you
take the book's in the *Your edits and the book* window ([importer
guide](importer.md#repair-in-place)). Importing a pregenerated character or NPC
also imports each spell it names that the library does not hold yet, and places
it on the sheet; a spell no open book prints is listed as missing in the
character's biography. A printed spell the
world lacks lands beside the rest on the next import or repair of the shelf.

![](../releases/v9.1.0/magic-spell-missed.png)

*A printed spell on the sheet after the import that adds it.*

Spells import before classes, so a class's starting templates find the
spells their spellbooks name. A class whose page prints its own repertoire
carries it as references to the imported spells, and every spell pick the
class asks is held to that list at the level the character casts
([classes guide](classes.md#picks-a-character-still-owes)).

## Disabling

*Uninstall — Strip Spell Data* (in the *ACKS Extras* folder of **Compendium
Packs → ACKS II — Extras → Macros → ACKS Extras Macros**) removes the fields
from every spell in the world, on characters and on unlinked tokens, and
keeps the system's strings, so a spell still shows its stat line with the
module gone. It also deletes the effects casts left on characters and
unlinked tokens, ending those casts as it goes: a sealed door is reopened and
a held cast posts its end card. The power ledger and research records stay.
Spells inside compendiums are not touched. Run it before disabling; it needs
the module's code.
