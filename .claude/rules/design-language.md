# Design language: one look, one meaning (canonical)

The owner, 2026-12-23: "design language in colors shapes button presses etc
that communicate the same ideas consistently", kept "so it can be modified
later from one style control board". The table is the session's reading of the
design system, approved as a board the same day.

| It means | It looks like | The part |
| --- | --- | --- |
| A window over an object of the game, or that holds some | One header: the picture and the name in the burgundy title bar, white words, on the one paper | `lib/window-head.hbs`, `lib/header-band.mjs`, `lib-parts.css` |
| A question, a reference, a tool or a setting | No frame: its name in burgundy on the paper over a line, its close seen when pointed at | `acks-extras-loose` (`lib/window-frame.mjs`), `--acks-extras-frame-other` |
| A window about something that is no single body: a party, a place, a faction, a domain, a school | A thick title bar, lower but still thicker with no scene, its scene across it and its name and buttons in one row at the foot on the bar's own color, solid | `abstractHead` (`lib/scene-art.mjs`), `--acks-extras-head-thick`, `-scene`, `-fill` |
| The main act of a window, one to a window | Filled | the footer's `ok` or `yes` button, `acks-btn` |
| Any other act | Outlined | a plain `<button>`, `acks-btn--secondary` |
| An act that deletes for good, in words | Outlined in red ink | `acks-extras-harm-btn` |
| A button's size | One face, weight and size; a small one on a row or a heading | `acks-btn--sm`, `acks-extras-frame__chip` |
| A button whose press throws dice, in words | The same in the display face; filled only as the window's main act | `acks-btn--roll`, on any button |
| A table | A burgundy head, striped rows, one type size | `acks-table`, with `acks-table--compact` for tighter cells |
| Whose window it is | The faction's color in place of the burgundy, on a window about that faction alone | `wearColor` (`factions/apps/front-page.mjs`), `--acks-extras-house` |
| Where you are in a window of many pages | Groups down the side, the open page filled: its group's pages under it, or as tabs across the top | `lib/tab-groups.mjs` (`ui-style.md`, "Tabs") |
| On, or picked from a few | The same fill as the main button | `aria-pressed="true"`, `is-on` |
| One place on an ordered scale with two ends | Tabs hung from one line, the one it stands on filled and longer; gold-lined for one in force only for now | `acks-extras-scale`, `lib/scale.mjs` |
| Yes or no, or one of a few | A square ink box, round for one of a few, with a burgundy mark when on | a plain checkbox or radio, `--acks-extras-tick-*` |
| The picked row, card or tile | A tint and a heavy edge | `acks-extras-pick is-on` |
| A person, and where they stand | A portrait, or Foundry's outline on the window's color, in the zone that is their status; one line under the name says why | `acks-extras-person`, `lib/portrait-board.mjs` |
| What somebody did | A letter a deed in an ink box, oldest first, with a key; no color, no rank | `acks-extras-deeds`, `lib/record-strip.mjs` |
| Given by another thing, or changed by a hand | Gold, with two open hands | `acks-extras-frame__chip is-gold`, the `given` names |
| A figure that follows a book's errata, not the printed page | Blue, with the word; its icon is letters and a check | `acks-extras-frame__chip is-errata`, the `errata` names |
| Where magic comes from | An icon on its gem, in a square box: a list, its slots, its spells. Amethyst arcane, sapphire divine, emerald fairy, turquoise gnosis, rubellite eldritch. A way to cast, as a ceremony is, has an icon and its source's color, never a color of its own | `acks-extras-source` with `data-magic-source`, `MAGIC_SOURCES` |
| Magic of no named source | Plain ink, with a swirl of stars or the word | `acks-tag is-pow`, the `magic` names |
| What a class trains in | An icon on a metal, in the same box: bronze fighting, gold thievery, tin tactics | `data-training`, `TRAINING` (`lib/looks.mjs`) |
| Hit points, Hit Dice | A heart in blood red, its figure plain ink | `acks-extras-blood`, `BLOOD_ICON` |
| A race | An icon on a color of nature, in the same box; one to a race, picked on the race's window | `data-race-look`, `RACE_LOOKS` |
| Where the adventure is | An icon on its color, round: slate dungeon, green wilds, mud brick settlement, blue sea | `acks-extras-setting` with `data-setting`, `SETTING_LOOKS` |
| Time, what players do not know, money | An hourglass, a struck-out eye, coins, in plain ink | `fa-hourglass-half`, `fa-eye-slash`, `fa-coins` |
| An alignment | A laurel crown lawful, an oak leaf neutral, a horned skull chaotic, in plain ink, with the word | game-icons `laurel-crown`, `oak-leaf`, `daemon-skull` |
| A color on a map | What the map's own key says, in the book's colors, and never off the map | the map's key |
| What a page in the side bar is about, or that it misses something | Its icon alone in the color of that meaning, white on the open row: orange for the triangle; every other icon is burgundy | `meaning` in `TAB_GROUPS`, `data-means` |
| A kind of damage | The book's own symbol, in ink or its red, never moved | `acks-dmg` with `data-acks-dmg`, `damageTypeIcon` |
| Empty, or not there yet | A dashed line in faded burgundy, its words the same | `--acks-extras-empty-ink` |
| Locked: cannot be changed or pressed now | The same control, grey, never faded, its answer still marked | `disabled` |
| Careful, then harm | Orange with a warning triangle, then red with a burst, always with the word; words on an orange ground are plain ink | `is-warn`, `is-neg` |
| A row the pointer is on, where a press acts | A line over and under it | `--acks-extras-point-line` |
| An act on one row | A bare glyph, filled when on | `acks-extras-ctl`, in `acks-extras-ctls` |
| How many, or a spell's level; a spell's type | A small box on the lower corner of the picture; on its source's color, on the upper one | `acks-extras-corner`, `lib/spell-corners.hbs` |
| How a spell is known | A chip on its row that opens it: a book and its pages, an ankh for a deity, a scroll for loose pages, a double helix for blood; gold when given or set by hand, orange when its book is gone | `acks-extras-known`, `magic/spell-known.mjs` |
| What sets a thing up | Shown in edit mode alone, by the switch in the title bar | `lib/edit-mode.mjs` |
| A roll | A filled die: a click rolls, a right click opens its numbers | `acks-extras-frame__mini` |
| A page of a book | A dotted underline, in the sentence or on the line of pages under a group | `lib/page-links.mjs`, `acks-extras-pages` |
| How much is left of what runs down | A cell filled from its foot, in a list's color or burgundy, its words plain ink | `--acks-extras-left`, `acks-extras-frame__board` |
| A result in chat | Head, result, reasons, then buttons | `lib/roll-card.mjs`, `acks-chat` |
| Scenery, or the one creature or people a window is about | Across the title bar, or the whole picture beside the fields | `headScene` in `lib/window-head.hbs`, `acks-extras-portrait` |

**Glyphs** are Font Awesome's, which Foundry ships. Which one means what is the
session's choice: `fa-pen` edits, `fa-xmark` takes off a list and leaves the
thing, `fa-trash` deletes it (with `acks-extras-ctl--danger`), `fa-plus` adds, `fa-right-left` exchanges two things,
`fa-star` marks a favourite, `fa-mound` a lair (`acks-extras-gi--cave-entrance`), `fa-thumbtack` keeps a thing here, `fa-dice-d20` rolls against a number, `fa-dice`
rolls anything else, `fa-spell-check` marks errata,
`fa-hands-holding` what is given or changed by hand, `fa-triangle-exclamation` careful,
`fa-burst` harm, `fa-check-double` that it worked, `fa-book-bookmark` a page of a book.
Those six are kept beside their colours on the board (`--acks-extras-*-icon`), and
a tag, a callout's label and a result draw theirs with no markup.

- **An icon of a thing or a person fits the setting** and is a game-icons drawing with a
  Font Awesome stand-in: `fa-solid fa-crow acks-extras-gi--raven`, its file named in
  `styles/lib-icons.css`, or `iconFor` where code draws it. The files are never copied.
- **To change the look, change the first rules of `styles/lib-parts.css`**: the
  board, then the colours that differ by paper. Each
  block of it is one meaning, and every window and card reads it. A feature's
  sheet places the parts and gives none of these meanings a colour of its own.
- **A new meaning is added there, here and in `lib/style-catalog.mjs` first**, then used: that list is what a GM can change in the Style window.
- **A board is drawn from the parts**, never by hand: `node tools/board.mjs
  <folder>` writes the key, a row for each meaning with its colours as swatches
  and the real part on both papers, and the stylesheet a new artboard links. A
  colour of the first rule with no row stops it; the rows are
  `tools/board/key.mjs`.
- **Every word, icon and control line of the board meets the contrast floor**
  (`ui-style.md`, "The numbers") on each ground it stands on, on both papers.
  `npm run analyze` measures it with Color.js from the `words` and `marks` of
  `tools/board/key.mjs`; a new colour names its grounds there. The same command holds every two meanings
  apart (`ui-style.md`, "The numbers") from the key's `apart`, words with words and
  lines with lines; quiet words are a shade of plain ones, not a meaning.
- `npm run analyze` refuses gold or a burgundy ground outside
  `lib-parts.css`, an on state drawn by weight, outline or underline, a drawn
  texture, a second glyph for a meaning above, a template's table without
  `acks-table`, and `acks-btn--roll` on a button that is not known to roll or
  missing from one that is (`ROLLS`, `analysis/html-validate.config.mjs`). It cannot tell whether any other right part was picked, or count main
  buttons: the board's reviewer does.
