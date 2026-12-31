# Magic items — Decisions

## 2026-11-17 — A `magic-items` feature rolls the imported item tables — SUPERSEDED IN PART 2026-12-10

The owner's goal: "letting the TT effort start to get those tables of items (and
magic items!) going too". The Judges Journal's and the Treasure Tome's item
generation tables are imported as the `magicItemTables` registry document
(`docs/importer/MODEL.md`, "The magic-item and arms tables"); this feature is the
consumer that rolls them.

**Ruled.** The feature's slug is `magic-items`, lang root `ACKS-MAGICITEMS`, because
`docs/magic/DECISIONS-through-v11.14.5.md` ("Three features, one vocabulary",
2026-09-24) names `magic-items` ("the item model, powers, charges, use,
generation") as the second of magic's three features, and a roll that generates an
item is its generation. It is not part of `magic` (the spell primitive).

The first slice is the chain walk and the service, with no window:

- **The walk is a pure module** (`chain-logic.mjs`). The tables and the roller are
  arguments, the die of every roll is read off the list's own bands, and nothing
  that can be wrong in a table throws: a list that does not tile, a roller that
  answers another die and a hop that leads nowhere each end the walk with a named
  code and the steps already rolled.
- **A hop is followed only where the importer wrote one.** A list is a hop list
  when a band holds a `hop` key of its own. A band of such a list without a string
  hop is flagged `unresolved-hop`, never read as an item: dropping a RollTable
  re-ranges a row and deletes its `hop`, and the walk reports that instead of
  returning the row's words as if it were a finished item.
- **The roll is offered as a `services` contract**, `magic-item-roll` v1
  (`docs/lib/API.md`), so a consumer outside this feature (the treasure hoard
  generator) rolls an item without importing it. `uuid` on the item is reserved,
  always null, for the slice that links an imported item.
- **Per-list cites.** The document's `cites` name a whole table's pages, and
  `classic` holds eight lists. The importer records each list's pages beside the
  captions (`listCites`, `docs/importer/MODEL.md`), so a roll's tooltip points at
  the page the list was read from, and at the Tome where its version replaced the
  Journal's.
- **The roller is `roll(expr) -> {total, sides}`**, and the walk checks `sides`
  against the die it asked for. The few lines that turn a Foundry `Roll` into it
  (`foundryRoller`) are written here; the treasure topic's hoard roller has a
  second copy, which is not in this tree. One copy belongs in lib.

**Rejected.** Drawing from the projected RollTables (`drawQuietly`): the RollTable
holds a tail as one result per outer band and loses the nested die, and a hop
survives a drop only where the same range stood. A roll card template with its own
CSS, instead of the shared card. Lang keys for the rarity and category names: they
are the Judge's captions, from the book. A coarse table-level cite for a list.

**What it cost.** A second place that writes the document's id (`MAGIC_ITEM_DOC`,
pinned to the importer's by `tools/test-magic-item-roll.mjs`), and a second copy
of the Foundry roller until lib has one. The gritty style starts at the heroic lists,
the only rarity lists the document holds. A Judge's override of one list replaces its
whole table (lib's per-table layering), so the table's other lists leave `starts()`.

## 2026-11-17 — The roller is a macro and an entry point, with no Token controls button

The owner approved the roller's design ("I approve the UI for the roller"): a window
"Roll a Magic Item", GM only, with a Style, a Category and a Rarity select, a hint
that the card is whispered to the GM, and Cancel and Roll; and a card whispered to the
GM with a row per chain step and a strip for the item. On the control: "Roller is macro
only, but it might get called by UI elements later."

**Ruled.** The macro "Roll a Magic Item" opens the window; there is no Token controls
button. The roll and the post are one callable function, `rollAndPost`
(`acksExtras.magicItems`), and the window's Roll button calls it, so a sheet or a
control added later calls it without the window. The window has no Reroll button.
The item strip is a section of the card of its own (lib's card has no slot for one),
and a step's row text sits under the list's caption.

**Rejected.** A Token controls button now. A card template with CSS of its own (the
2026-11-17 ruling above already rejected it for the shared card).

**What it cost.** The Judge reaches the roll from the macro bar or the compendium, not
from the canvas. The item strip repeats the card's column headings over a table of one
row.

## 2026-12-10 — A list's page is its sub cite, and a roll reads its tables after they load — SUPERSEDED IN PART 2026-12-15

The owner, 2026-12-10: "The whole point was to move away from custom, hidden data, maybe by extending core data types. It seems like C is the answer." Example: after Import Everything a roll on the classic potions list shows a tooltip naming the book and pages that list was read from, and the Treasure Tome's version of the list names the Tome's pages alone, though the Journal's list of the same id was read too.

This supersedes in part "2026-11-17 — A `magic-items` feature rolls the imported item tables", its "Per-list cites" bullet: the intent stands, the store changes (the importer's ruling is "2026-12-10 — The magic-item tables are RollTables of the rules compendium, and a list cites its own pages").

**Ruled.**

- `describeList` reads `citeOf(magicItemTables, table, list)`: the document's `subCites[table][list]`, else the table's cite. A table of one list carries its list's pages as its own cite. The table the roll reads has no `listCites` key any more.
- `rollMagicItem` and the roller window await `ensureMagicItemTables` before they read the tables (every codec table of the document, a table already held skipped), and the treasure deal panel and a deal's magic cards await it too.

**Cost.** A roll on a cold seat waits for the document's tables to load once. A `tables` argument passed in skips the wait and carries no page: its cites are the registry's.

## 2026-12-30 — An item a list only names is made from its row

The owner, on a card, chose "Both in the next release" for two faults of the item import: rolls that miss or mistake their item, and the 71 potions of a spell and 48 plain arms no page describes.

**Ruled (the session's reading).**

- **A row finds only an item of its own kind** (`importer/item-links.mjs`), its noun, notes and strength set aside.
- **The items are made from the imported lists' rows**, on a shelf of their own, "Listed Magic Items". A potion casts the imported spell and takes its caster level and save from the first described potion of its book. A potion whose spell or page is not in hand waits for the next import; an item made without the costs is priced by it.
- **Prices come of the costs of an item by its effects** (RR 391; TT 18). A potion of a spell found at two levels takes the lower one (JJ 142; TT 58). An arm's price leaves the ordinary arm's own cost out.
- **A find is the item as the row says it is** (`rolled-item.mjs`): a plain arm takes the figures of the kind rolled for it, an item of several strengths or pieces the name and price of the one named, a potion of one type the type thrown. The library's copy never changes.

**Rejected.** A concealed variation holding the bonus: a second store for figures the item's own fields hold.

**Cost.** The bonus against one kind of creature is words on the item, as on every imported arm. A row's "Weapon +1" with no kind rolled leaves its figures for the Judge.
