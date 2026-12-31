# Appearance

Every window this module opens — and every window the ACKS system opens — is
drawn from one palette: the burgundy spot colour and warm black the books are
printed in, on parchment or on tooled leather depending on your seat.

How all of it looks is a **style**, and the module ships two: **ACKS**, the
book look above, and **Foundry default**, which uses Foundry's own faces and
colors. A Judge picks the style for the world and can change any of it; a
player can draw either shipped style on their own seat instead.

## Change the style

The **Style (GM)** macro in the *ACKS Extras Macros* compendium opens the Style
window; so do the settings:

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Press **Open the Style window**.
3. Press **Use** on **Foundry default**.

That draws Foundry default for everyone. The style in use stands in the socket
on the window's **Style** tab with the others beside it. **Use** on one draws it,
and so does dragging it into the socket or the list at the socket's head. Under them
is a sample of the real buttons, marks and table, on light and on dark paper.

The other tabs hold every value, one row for each thing it is for. A color you
pick is drawn at once, on your seat alone. **Save** keeps it, and the arrow
beside a value puts back the shipped one. A shipped style is never written
over: saving a change to one makes a new style with your changes in it.

A style of your own is a rollable table, so everything Foundry does with a
table works on it: its menu in the **Rollable Tables** sidebar tab duplicates,
exports and deletes it, and takes in one from another world. Its sheet is the
Style window. Each row holds one value you changed, and what no row
names stays as shipped; a row the window cannot use is counted under the style's
name. A size has a least and a most, and the window tells you when words get hard
to read on the color you picked. If the table in use is deleted, the world goes back to
the ACKS look.

## Turn the ACKS look off

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Pick **Foundry default** under **ACKS look**.
3. Press **Save Changes**.

Per player; it changes nothing for anyone else at the table.

| Setting | What it does |
| --- | --- |
| **World default** (default) | Draws the style the Judge picked, [above](#change-the-style) |
| **ACKS** | The ACKS palette and lettering, everywhere this module draws |
| **Foundry default** | No ACKS palette and no ACKS lettering anywhere: Foundry's faces and sizes, its yellow on what is pressed or picked, and plain ink for the rest. Hit points keep their red heart |

Foundry default covers this module's own windows and roll cards too, not just the
system's. The Style window keeps to your look as well, until you open another
style in it or change a value to try it out. Pressing **Use**, or saving the style in
use, sets your own **ACKS look** back to **World default**, so you see what the table sees.

Two honest limits. **It gives you the ACKS *system's* look, not a neutral
Foundry**: the system itself paints every window header and hardcodes some of its
own dialog colours, and turning this module down cannot turn that off. And
**light versus dark is Foundry's business** — there is no ACKS palette left to
choose.

## Pick a colour scheme and a text size

The module has no colour-scheme or text-size setting of its own. Both are
Foundry's, in **Settings tab → Game Settings → Core → User Interface**, per
player:

- **Theme and Color Scheme** — Foundry lets you theme application windows
  separately from the rest of the interface, and the ACKS palette tracks
  whichever of those applies to the window you are looking at.
- **Font Size** — sets the size of every ACKS surface — follower cards, module
  windows, and, under the ACKS style, the system's sheets — along with the rest of
  Foundry. Foundry's **Interface Scale** applies on top of it.

### A dark seat

With Foundry's application theme on Dark and the system's own sheet of Marcus, a
character of yours, open:

1. You see **Marcus**.

   ![](../releases/v4.0.0/character-sheet-dark.png)

   *The system's own character sheet on a dark seat, in the ACKS palette.*

### A light seat

The same sheet with the theme on Light:

1. You see **Marcus**.

   ![](../releases/v4.0.0/character-sheet.png)

   *The same sheet on a light seat: ruled page, boxed write-in fields.*

## Choose how much styling the system's sheets take

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Pick **Palette only** under **ACKS styling on system sheets**.
3. Press **Save Changes**.

This decides how far the look reaches into the windows the ACKS *system* opens.
Per player, and ignored under Foundry default.

| Setting | What it does |
| --- | --- |
| **Full dress** (default) | Banners, tabs and ACKS write-in fields throughout. The character sheet opens wider to fit them |
| **Palette only** | The system keeps its own layout, spacing and width; only the colours change |

Both follow Foundry's colour scheme. There is no separate on/off switch for the
system sheets' theme: **ACKS look → Foundry default** is the opt-out for both.

## Choose what the world opens on

One setting for the whole table, asked once at the world's first launch (a
window offers the three choices to the Judge's seat) and changeable any time after:

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Pick **ACKS system sheets** under **Default look and sheets (world)**. You see **Save Changes**.

| Choice | What it does |
| --- | --- |
| **Foundry — no ACKS styling** | The Foundry default style, until you pick another; sheets fall back to the next set that has one |
| **ACKS system sheets** | The ACKS style, and the system's own sheets wherever it has one |
| **ACKS Extras sheets** (default) | The ACKS style and this module's sheets throughout |

A type the chosen set has no sheet for takes the next set's — Extras, then
the system, then Foundry — so nothing is ever left without a sheet. Each
player's own **ACKS look** setting above still wins on their seat when it is
ACKS or Foundry default.

Changing it asks for a reload, and after the reload every actor and item
opens on the chosen set. If you had pinned a type through Foundry's
**Default Document Sheets** (Settings tab → Game Settings → Core) to one of the ACKS sheets, choosing a preset releases that
pin so the preset can govern; a pin naming a third-party sheet is yours and
stays. Pin a type again afterwards if you want one type to differ from the
rest.

## Where the ACKS compendia live

The **Compendium Packs** sidebar tab keeps this module's compendium in an
*ACKS II — Extras* folder, with the *ACKS Extras Macros* pack in a *Macros*
folder inside it, rather than loose at the root. The system's own packs stay in
the system's own folders, and the packs the importer builds from your books are
shelved in a *From your books* folder beside it, which comes with the first book.

1. Open the **Compendium Packs** sidebar tab. Press **ACKS II — Extras**. You see **Macros**.

   ![](../releases/v2026.11.29/lib-compendium-folder.png)

   *The Compendium Packs tab with the ACKS II — Extras folder open.*

A folder is matched by name, so a module declaring one of the same name lands
in it rather than making its own. If you have rearranged the sidebar and want
the declared shelves back, a Judge runs the **Restore the Compendium Library
(GM)** macro from the *ACKS Extras Macros* pack; it asks first, and says that
folders you moved packs into, custom ordering, locks and player visibility go
back to their defaults.

## Animate attacks and spells on the map

Install and enable [Automated Animations](https://foundryvtt.com/packages/autoanimations),
with [Sequencer](https://foundryvtt.com/packages/sequencer) and
[JB2A](https://foundryvtt.com/packages/JB2A_DnD5e) (the free edition is enough).
There is nothing to set up in this module: each attack and spell card then plays
an effect on the map.

- **A hit lands on the target and a miss goes wide.** The effect goes to the
  target the attack was made at, even if you have targeted someone else since.
- **A weapon takes the row of Automated Animations' menus its name matches.** A
  weapon no row matches plays that module's *Sword* row in melee, *Bow* for a
  missile and *Dagger* when thrown. A creature's melee attack plays *Unarmed
  Strike*.
- **A weapon can have an animation of its own**, set by the **Automated
  Animations** button in the menu on the item sheet's header, or by a row for its
  name in that module's **Automatic Recognition** menu.
- **A spell needs a row of its own.** It plays only if its name matches one.
- **A whispered or blind attack keeps its result.** It plays, on every seat, the
  way a hit does, whether it hit or not.
- **A hidden token's cards play nothing,** so an effect never shows where it
  stands. A status effect is the exception: Automated Animations plays those
  apart from the card, on a hidden token too.
- **With Dice So Nice,** the effect waits for the dice, so the map never gives
  the roll away.

An attack rolled with no weapon behind it has no name to match and plays nothing.

## Colour is never the only signal

No distinction in this module is carried by hue alone: a lit lamp and an unlit
one differ by the weight of the glyph, a magical light and a mundane one by
their marks. That is partly the books' own discipline, one spot colour and a
black, and partly so the interface reads on a colourblind seat, in greyscale,
or printed.
