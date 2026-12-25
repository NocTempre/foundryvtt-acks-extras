# Magic items

A magic item is rolled down the item-generation tables of your own Judges
Journal and Treasure Tome. The rules tables arrive with Import everything
([importer guide](importer.md#rules-tables)). With nothing imported the roller
says so and shows no figure.

## Rolling one

The window is for GMs only; a player who runs its macro is told so. On the
**Roll a Magic Item** macro ([Macros](#macros)):

1. Press **Execute Macro**. Pick **Classic** under **Style**. Press **Roll**. The chat shows **Magic Item**.

- **Style** is Classic, Heroic or Gritty.
- **Category** applies to Classic: *Roll the type* rolls the type list and follows
  it to a category list, and the other options start at an imported classic list.
- **Rarity** applies to Heroic and Gritty, one entry per imported heroic list.

The picker a style does not use is off, and a list your import did not read is
greyed, marked *not imported*. **Cancel** posts nothing.

## The card

The card is whispered to the GMs. It lists each list the roll passed through with
its name, the roll (`1d100 = 57`, or `7 › 2` where a list ends in a second roll
on a smaller die) and the row's text, then the **Item** the chain ended on. A
roll's tooltip gives the die, the band and the page the list was read from, or
*Set by hand* for a list changed on its own sheet (**Compendium Packs tab → ACKS
Extras — Rules Tables → Magic Item Tables**). A note under the card means a list it pointed at is not imported, or
it would have looped: the item stands as it was reached.

## Macros

**Roll a Magic Item**, in **Compendium Packs → ACKS II — Extras → Macros →
ACKS Extras Macros**, opens the window.

## Common problems

**"No magic-item tables are imported."** The Judges Journal's item tables are not
in this world, and the macro rolls once they are imported.
