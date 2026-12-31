# Errata

Printing errors in the books this module imports, places where a book disagrees
with itself, and what the module does about each. An entry names the book, the page and the place, and may quote the least that
shows the error: the wrong word or figure, and what it should be. Never a whole
sentence or table, and nowhere but in this file. The words and figures the
module uses still come from your own copy at import, read past the error.

A place the importer corrects carries a note naming the entry, with a link that
opens the printed page.

Each heading is the id the importer's register declares (`meta.errata` on a
grid, `meta.gridClassErratum` or `meta.familiesErratum` on a record), or the
id a DECISIONS entry names where no row can declare it. The register lint
refuses a declared id this file does not define, and
`analysis/errata-notes.mjs` a note or comment that tells of an error and names no id.

A typo has one right reading and is a line under **Typo**, at the end of this
file; Use errata never touches one. A rule printed two ways can be played
either way: the module plays the written rule, and an entry marked **Setting**
plays the other reading while Settings tab → Game Settings → ACKS II — Extras →
Use errata is on (off by default; `scripts/lib/errata.mjs`), and each figure it
changes wears the Errata mark. An entry marked
**Suspected** has no second place to test it.

## ax3-p223-offset

- **Where:** AX3 p.223 (PDF page 225), the second regional demand grid. Rows
  are numbered by market across both grids, so this page holds rows 14–25,
  and the error is in rows 21–25, its last five.
- **The error:** from row 21 on, the figures fall out of step with the market
  names by one row. Each of rows 22–25 carries the figures of the market named
  on the row above it. Row 21 carries the figures of the market at site 29,
  which the grid does not name. Site 44's market is named on row 25 and has no
  figures on the page.
- **What the importer does:** reads row 21's figures onto site 29's place, and
  each of rows 22–25 onto the market named one row above it (sites 34, 36, 42
  and 43). It writes no figures from this page for site 44's market, whose
  families AX3 p.30 prints and whose class AX5 p.6 and AX6 p.5 print. On a
  world imported before the correction, it moves the base demand and class
  this page wrote onto the right market. It also clears them from site 44's
  market. A base or class from another book, or one you set yourself, stays.
- **Evidence:**
  - AX1 prints three of these markets in a grid of its own. Its column for
    site 34 matches row 22 in 31 of 31 cells, the one for site 36 matches row
    23, and the one for site 29 matches row 21, each 31 of 31. Two rows
    holding different markets match in a median of 8 of 31 cells (90th
    percentile 18, highest 28).
  - AX3's domain record for site 34 (p.30) prints the class of row 22, not row
    21. Its urban families fall in that class by the families bands of RR
    ch. 8.
  - Nothing above row 21 is shifted. AX1's columns for sites 28 and 22 match
    their own rows, 31 of 31, and row 20's record agrees with its row.
  - A second printing attests only the steps from row 21 to 22 and from 22 to
    23. Rows 24 and 25, and site 44 having no figures, follow from the pattern
    and have not been checked against another printing.
- **Ruling:** `docs/markets/DECISIONS.md`, 2026-10-28, "AX3's demand grid is
  corrected as printing errata".

## ax3-p222-class

- **Where:** AX3 p.222 (PDF page 224), the first regional demand grid: the
  class cell of row 6, "VI" where the record has "IV", beside the name of site 9's market. That market's
  domain record is on AX3 p.29.
- **The error:** the grid's class cell disagrees with the domain record.
  The record's urban families fall in the record's class by the families
  bands of RR ch. 8, and not in the grid's. No row from 4 to 8 carries the
  record's class, so this is a single cell and not a shift.
- **What the importer does:** imports the record's class, as it does for any
  record that disagrees with its grid row, but does not warn about this one.
  The place carries a note naming this entry.
- **Ruling:** `docs/markets/DECISIONS.md`, 2026-10-28, "AX3's demand grid is
  corrected as printing errata".

## cat-class-experience

- **Where:** the OSR Catgirl, the three classes' level tables (`cat.classTable13`,
  `cat.classTable17`, `cat.classTable20`, on PDF pages 13, 17 and 20) and the
  Oathkeeper's table, row 12.
- **The error:** the experience column disagrees with the class-creation
  procedure the book's own design pages name. Of the 30 priced rows, 9 differ:
  levels 8 to 11 of the first table, level 7 of the second and levels 7 to 10
  of the third. In the first table one save cell of row 12 also departs from
  the chassis' band.
- **What the importer does:** prices levels 1 to the maximum from the class's
  build (the builder tables of your own Judge's Journal), keeps the picture's
  figure on each row past the maximum, and lends saves and attack from the
  chassis class. A world with no builder tables shows the experience blank on
  levels 1 to the maximum. Every other cell is the picture's.
- **Ruling:** `docs/importer/DECISIONS.md`, 2026-11-30, "The Catgirl classes'
  picture tables are read cell by cell".

## hfh-p199-eldritch3-example

- **Where:** HFH p.199, the left column's paragraph on the third Eldritch value.
- **The error:** its worked example rounds up where its own second sentence
  rounds to the nearest and halves up, as the first two paragraphs' examples do.
- **What the importer does:** takes the sentence, read from the page at import:
  `levelShare` is rounded to the nearest, a half up, so only the example's level
  differs.
- **Ruling:** `docs/importer/DECISIONS.md`, 2026-11-30, "The ceremonial grids,
  the eldritch shares and a doubling people are read, and a share of the level
  is a lookup in a grid".

## wounds-printing

- **Copied wording:** RR pp. 520-521, Cold and Necrotic band 3 faces 1 and 2 and band 4 face 1 list the cells a result follows in the burn table's wording ("burned off", "blackened"); the map resolves each by its role in its own table.
- **A cross-table reference:** RR pp. 522-523, Piercing band 3 face 2 and Poisonous band 4 face 1 cite "legs crushed", which no cell of their own table states; the map points at the one Arcane cell that does.

## mm-p353-age-hit-dice

- **Where:** MM p.353, the rounding of Hit Dice under Monster Age Adjustment, against the ancient monster worked out below it and most young printed in MM ch. 2.
- **The error:** the sentence rounds to the nearest 0.25, the example drops the fraction. Dropping it from an exact third gives 41 of 49 printed babies (the sentence, 30); from a half, 62 of 69 juveniles (the sentence, 53 to 62, as ties go). Only the example attests the old and ancient.
- **Setting:** on, "Work out its figures" rounds an aged creature's Hit Dice down and the card says so. A figure typed by hand stands.

## mm-p353-age-speed

- **Where:** MM p.353, the rounding of an aged monster's speed, against the same example, whose 135' is no multiple of the sentence's 30'.
- **What the module does:** leaves a speed midway between two steps where it is, as the example does.

## mm-p357-tame-approach

- **Where:** MM p.354 and RR p.106 against MM p.357: two bonuses, +1 and +2, for one reaction roll, a trainer approaching a tame creature nobody handles.
- **Setting:** off, "Take it in hand" adds MM p.357's, which the roll's own procedure prints; on, the trainer's page's, +1, which two places print. The board edits either.

## jj-p232-shop-goods

- **Where:** JJ p.232, the value of a shop's goods: the sentence multiplies the die by the earnings (160gp in the example), the example by the coin (240gp).
- **Setting:** off, a building's goods follow the sentence; on, the example. A figure typed by hand stands.

## jj-p102-dungeon-rounding

- **Where:** RR p.387 rounds a dungeon's experience per family up, JJ p.102 to the nearest, for the same penalty.
- **What the module does:** the domain's month follows JJ p.102.

## jj-p112-bidding-war

- **Where:** JJ p.112, a cost "increased 500%": the sentence makes it six times the cost, the example five.
- **What the module does:** follows the sentence; the Vagaries window edits the figure.

## rr-p459-pillage-example

- **Where:** RR p.459, the example's 3,500gp stronghold secures "4 square miles"; by RR p.338 it is about 6. The module reads the table.

## rr-p114-training-time

- **Where:** RR p.114 and the time and cost table of p.431: how long two troop types, slingers (1 or 1.5 months) and medium cavalry (6 or 4), take to train.
- **What the module does:** follows the table, whose marshal costs fit its own times.

## rr-p143-wolfsbane

- **Where:** RR p.143 and MM p.209 print two saves and two results for one strike: Death and "as if rebuked", Paralysis and "as if its morale had failed".
- **What the module does:** follows RR p.143.

## domain-record-sums

- **Where, each a line of a domain record against its own rows or factors:** AX1 p.27, the stronghold's total, 179,250gp for parts of 183,250gp. AX3 p.27, the tribute's total, 28,575gp for 28,600gp, and p.28, 22,875gp for 12,875gp. AX3 p.29, the stronghold's total, 199,500gp for 159,500gp. AX3 p.31, the garrison's "1,256 x 2gp", where the total fits 4gp, and the stronghold's total, 297,250gp for 447,250gp, which leaves out the wall. AX3 p.32, four expense lines count the header's 700 peasant families and the revenue lines 725.
- **What the importer does:** imports the figures as printed and keeps the printed total in the line's note.

## ax3-p222-alike-rows

- **Suspected:** AX3 p.222, rows 11 to 13 carry the same 31 figures. Imported as printed (`docs/markets/DECISIONS-through-v11.14.5.md`, the entry on market 20).

## Typo

A wrong letter, number, name or page reference whose meaning is plain. A line opens with its id and says where, what is printed and what is meant.

- **ax1-p12-room-range:** AX1 p.12, the hospital: "11q-r" for the three hospitalists' rooms, meant "11q-s".
- **ax1-p12-courtyard:** AX1 p.12, entry 11t: the courtyard is "(10a)", meant "(11a)".
- **ax3-p33-trade-total:** AX3 p.33, the trade total: "1,375gp", meant 1,357gp. Imported as printed, with the total in the line's note.
- **ax6-p15-helpers:** AX6 p.15, area A5: helpers come "from A9", which holds nobody, meant A6 (AX6 p.16 has the two posts call on each other). Imported as text.
- **dtc-p4-template-proficiency:** DTC p.4, the starting-templates row for rolls 13–14: one letter of the first proficiency. Read by the `ref` in the class's extraction map (`docs/importer/DECISIONS.md`, 2026-11-30, "A touched reader moves…").
- **jj-p278-restocking:** JJ p.278, the example's die for a small dungeon: "1d3-1", meant 1d3-2 as in the table on JJ p.277, which the module throws.
- **mm-p46-polar-bear-young:** MM p.46, the polar bear's young: "Baby cave bears", meant polar bears; the figures are theirs. Imported as text.
- **mm-p221-spelling:** MM p.221, the caravan guards: "equippped". Read past by position.
- **mm-p360-cave-bear:** MM p.360, the riding cave bear's juvenile value "8300", meant 830, and the plain one's baby value "40", meant 440 (MM p.45). No tool reads the table; the bear's values come from its own entry.
- **rr-p387-example-monster:** RR pp. 387-388, a cyclops worth "2,400" experience in two examples, meant 1,400 (MM p.94, JJ p.102), and the results worked out from it. Nothing reads them.
- **rr-p518-doubled-word:** RR pp. 518, 520 and 521: "both arms burned off both", the second "both" stray.
- **rr-p522-scar-word:** RR pp. 522-523, Piercing band 6 face 4, band 7 face 3, band 8 face 2 and Poisonous band 7 face 3: "noticeable" scarring, meant "notable". `SCAR_WORDS` (`lib/wound-cells.mjs`) reads it as the middle tier.
- **tt-p21-very-rare:** TT p.21, Gritty type I, magic items: "2% very rare" with no number, meant 1, as its "uncommon" and "rare" say. Imported with that number, marked in the deal.
