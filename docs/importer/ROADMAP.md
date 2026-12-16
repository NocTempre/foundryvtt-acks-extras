# Roadmap

Re-issued 2026-11-14.

Designed but not built. Anything here is deliberately absent from the code, not
missing from it.

---

## Two phases: unload from the book, then organize in Foundry

The importer builds documents while it reads pages. The owner's hypothesis is
that this one-shot shape drives its order and repair defects ("phase 1 unload
from book, phase 2 organize in foundry. I suspect a lot of wonkiness is getting
driven by attempts to one-shot it", 2026-11-13). Not built:

- **The adventure books** (places, maps, organisations, the pregens' feed,
  adventures) as a read, then a plan, then an apply, so that one confirm is
  counted from the plan. About fourteen landings and nine live walks; the
  risk is walls, storeys, links and the ids that pins and seats rely on.
- **The whole importer.** A record per entry (the executor's output, a reason
  for each miss, a stamp, the side products) held for the run; phase-2 passes
  that each compute a plan (create, update or leave) which one writer applies
  in batches; Repair as the same read run over a scope and the same apply under
  the repair policy, with one confirm and no second pass. About thirty landings
  and fifteen walks, and it is the first thing a new Judge runs. Holding the
  record past the run (a GM-owned world compendium of journal entries) is its
  own owner ruling, since it reverses DECISIONS 2026-10-29, "Nothing is imported
  without the book". It would supersede in part the two-pass repair of
  2026-11-11, the in-place write of 2026-11-04, the dry pass of Import
  everything (2026-11-04) and the page cache and repair scope of 2026-11-13;
  paired places (2026-10-24), later books superseding (2026-10-17) and "Every
  rebuilt document keeps its id" (2026-10-28) stand. The step order has no
  dated entry and needs one.
- **The import manager's steps and tabs by what a seat may do, not by `isGM`.** Phase 1 shows what a seat's permissions allow (connecting and reading a book, the audit); phase 2 shows each import step as its writes require. It was ratchet row M340's note (`ImportManagerApp#_prepareContext`, which reads no book) until that row left (importer DECISIONS 2026-12-11, "A `{"*":"*"}` row at no reads leaves as a null row does").

## Rebuking undead: the borrowers' own extractions

What is left is the OTHER entries that read the crusader's Rebuke Undead table
([DECISIONS.md](DECISIONS.md)) at a fraction of
their own level — a craftpriest at its class level, and the powers and
proficiency that control undead at a stated fraction of theirs. Each is a
`fromLadders` spec on its own entry naming the same class and table. The
fraction and its rounding are printed beside the rule and must be located,
not stated, but the spec cannot carry a locator: `materializeRolls` skips a
`fromLadders` spec, and `abilityDocument` copies `atLevelNum`, `atLevelDen` and
`round` off it as literals, so a borrower's fraction has no locator to be
read by.

## Cross-book merging beyond the current signals

Families merge today on a shared member id or a shared family suffix. Entries
that are the same creature under different names in two books — with neither
signal — still import as twins. A chef-authored alias would close it; the
question is whether that belongs in the register or in the binding.

The layer that joins books (a place two books print, which printing wins, a
link or an Adventure that crosses books) is rebuilt after each book's own
import is right, not patched meanwhile; the owner left a duplicate import
source unbuilt for now (2026-11-13). Its rows are under "Edits taken", "The
next books" and "What AX1 and AX3 still leave" below.

---

## Gear values the tables do not reach

Weapon damage, armour AC, and the cost and weight of anything the price grid
sells are read from the reader's own tables: the values are in grids, and
grids are read whole.

What is still unpriced, and why:

- **Structures** (43 entries), **lodging** and **provisions** are not in the
  adventuring-gear or clothing grids. They are priced in their own tables,
  which have no reader yet.
- **Barding** prints a dash for cost and encumbrance in the armour table; the
  figures live elsewhere.
- **Traps** carry a price in the equipment list and mechanics in the Judge's
  chapter; the trap documents come from the latter, and the price row is not
  joined to them.
- A handful of grid rows read a cost of zero where the page shows a dash or a
  qualifier, rather than declining to answer.
- **An adventure's own price table.** AX1 prints the cost of the three items
  it introduces in a grid beside their descriptions (AX1 p.69). Only the
  Revised Rulebook's grids are read by name, and the three descriptions state
  no cost, so the three import unpriced. A reader for a book's own gear grid,
  keyed by the item's row, closes it. The ballista's description also states
  no damage die, so it imports as a weapon without one.

## Mechanics an imported entry does not yet carry

The system's own packs still answer some things the import does not produce
from the reader's own book. The common shape: a NAME imports, and the
MECHANIC does not. Effect locators are the work that closes most of this, and
the per-category variants need a way to express "this entry, with one of its
choices already made".

- **Class training outside a class.** The class import states training as
  effects on a class document, which serves a character who HAS one of the
  printed classes. A
  custom class, a homebrew build, or a character configured without a class
  item has no other source for a fighting style, an armour rung or a weapon
  selection. These would have to become importable documents in their own
  right, from the class-construction chapter rather than from any one class's
  spread.
- **Per-category proficiency variants.** The register holds ONE entry where a
  configured variant per category is wanted: combat trickery, fighting style
  specialization, martial training and weapon focus each pick a category. And
  a number of combat proficiencies import by name and description with no
  effect locators, so what imports cannot do anything.
- **Henchmen proficiencies and powers.** About fourteen import by name and
  description only, so the hiring, loyalty and morale modifiers they carry
  are absent from the imported versions.
- **Two henchmen mechanics the abilities model cannot yet say.** Imported
  proficiencies and powers reach henchmen's domains through located typed
  effects. Two carry
  no locator: **Utter Domination's morale base** (its shape wants a ruling
  first: extras' `docs/henchmen/ROADMAP.md`), and **Inspire Courage's
  morale-roll bonus**, which reaches nothing at all.
- **The slayer proficiencies' bonus is not applied against a target's kind.**
  The three slayers read their bonus off the imported page (a level ladder for
  two, flat attack-throw and save rows for the third) and carry `vsKinds`, so
  the rows are listed and startable, but no attack or saving-throw roll reads
  `vsKinds` against the target. One slayer's scope omits two listed kinds that
  have no kind token; they wait for tokens.

## Money, trade goods, and what the weapon and armour grids leave unread

Coins and trade bars (copper, silver, gold, platinum) and furs are not in the
equipment grids at all — they are money and freight, priced in their own
sections. The elven helmet has no row in the books read so far. The weapon and
armour rows carry no description: the run-in entries (RR pp. 138–141) are not
read. Nor are the armour grid's special column, the poisons, the war machines,
the JJ's shield variants or AX1's weapons.

## A priced livestock row is still a thing, not a creature

`importEquipment` has ruled that a mule is a creature — a described `animal`
entry becomes an ACTOR. The price grid's own livestock section never got the
same treatment: 26 rows, and seventeen class templates name a riding horse.

Doing it needs two things a patch cannot carry: the actor-side dedup
`importEquipment` uses, and an answer for `resolveBase`, which searches items —
a template naming a horse would stop resolving to one and fall back to a bare
named item. The rows carry the section they were printed under, so the fact
needed to decide is already there.

---

## A definition heading that opens mid-line

`def.power.masteryofdominationanddeception` is a run-in whose heading does not
start its line: JJ p323 closes the previous entry with "Elven Courtier]" and
opens this one immediately after, at x=129 in a column starting at 72. Every
rule that locates a run-in assumes it is flush left — the stop that ends the
previous block, the section test, the column-edge check `assists.columns`
states. Nothing is currently wrong with what it extracts (it is an alias and
reads its target's passage), so this is a latent assumption rather than a
defect, and it is written down because the next such heading may not be an
alias.

---

## Variations: what the documents cannot yet say

Not built:

- **The masterwork families the schema cannot yet hold.** Instrument,
  structure and ship are printed in the same passage (RR p.161), but their
  benefits are Performance throws, structural hit points and speed — none of
  which is a `deltas` field. They want either new delta fields in extras or
  `conditional` entries (the schema's own "value claims reported to the Judge,
  never applied").
- **Gems.** The Gem Value table is printed in the Judge's Journal treasure
  chapter, and it is a ROLL TABLE (roll / value / type), not a quality
  variation, so it wants `kind.rolltable` in the treasure wave of "The Judges
  Journal charts not yet read".
- **Loot tables and class templates granting variations by default**, the
  legacy item flags onto documents and the carry-state model for the shield
  forms: `docs/equipment/ROADMAP.md` owns them.

## A companion's creature, linked to the actor it names

A template names WHICH creature fills an ability's companion slot — "Rat totem
animal" becomes `Totem Animal (rat)`, the selection on the ability — and that
is what the page says. The slot itself is filled from the table: the picker in
`abilities/companions.mjs` asks the moment such an ability lands on a
character, and the Inventory tab offers the slot after that.
What is not built is the LINK from the selection:
a slot whose selection already names the creature is offered the whole library
rather than opened on the rat.

The pieces are all present and pointing at each other. `resolveCompanion`
fills a slot from a cookbook `ref`, and leaves it alone when there is none —
which is every one of these, because the creature is chosen rather than named
by the ability. The selection is a NAME, and the monsters are imported as
actors from the same book. Matching the one against the other would pre-select
the picker, or fill the slot on import.

Two things to settle before it is built:

- **A name is not a ref.** "black cat" has to find the creature among the
  imported monsters, and a miss must stay a miss: filling the slot with the
  wrong animal is worse than leaving it open, because an empty slot reads as a
  question and a filled one reads as an answer.
- **Whose pass fills it.** `cookbookFillCompanions` already walks every ability
  and fills what it can, and is re-runnable — the natural owner. But the
  selection is written by the CLASS import, which runs before monsters, so the
  link can only ever be made on a later pass. That is the same shape the
  companion slot already has, so it is a matter of reading the selection where
  it reads the ref, not new machinery.

Until then the selection is the record, and it is a complete one: it says which
creature the template gives, which is all the page ever said.

## What the import does not yet produce from the system's packs

Every compendium a world holds stays in its sidebar (docs/lib/DECISIONS.md,
2026-09-02); the gaps here are content a GM can only get from the system's own
pack. The last measurement was a live import of the seat's six books compared
with each pack document by document; a miss can be a naming or modelling
difference rather than absent content, and the figures have not been re-run,
so re-measure (`npm run verify:compendium`) before authoring against them.

- **The monster legs were never measured.** The import of 287 monsters
  exceeded the audit's budget, so nobody has checked what the 34 monster
  documents the system's pack holds, and the import does not produce, contain.
- **Monster resistances and immunities** print as items in the system's
  monster-abilities pack; this module materializes them into `fields.defenses`
  by scanning the seat's own description prose against a shipped vocabulary
  ([COOKBOOK.md](COOKBOOK.md), "Defenses are materialized, never baked"), so
  the audit lists them as absent by design.
- **`Apostasy` is the one proficiency genuinely absent.** It appears in neither
  the Revised Rulebook nor the Judge's Journal, so it is ACKS I content or
  prints in a book this register has not read. Locate it before deciding
  whether it is a gap at all.
- **Spell lists.** A class whose list the book states in prose rather than on a
  repertoire page keeps an empty list and offers its tradition whole.

---

## A loaded book leaves nothing readable in the world (2026-09-03)

**Owner request.** Loading a book should put it in a **journal in the world**,
not only into places a Judge cannot open and read.

What is still not readable (a book the server holds is already a journal with
a PDF page, DECISIONS 2026-09-03):

- The **extracted prose**, as a book. It is materialized into the document each
  extraction creates (`prose.mjs`): a proficiency's paragraphs live in that Item's
  description with the page reference as the closing line. Readable, but only
  one entry at a time, and only by finding the Item first. **Location
  journals** are the one existing exception (`cookbookImportJournals` — one
  `JournalEntry` per `meta.group`, one page per keyed entry). The shape works.
  Nothing else uses it.

So a world that has imported everything holds hundreds of readable fragments
and, where its books are on the server, the books whole — but no readable
*extract*: no table of contents of what was taken, no way to read a chapter of
imported entries through, and no record of what came from which book at which
pages beyond the per-document citations.

**What has to be decided before the extract journal is built**, because each
answer changes the shape:

- **What a journal is per: the book, the shelf, or the extraction run?** A journal
  per book reads like the book and grows enormous. A journal per shelf matches
  how imports are already grouped and shelved. A journal per run is an import
  log, which is a different artifact answering a different question — possibly
  both are wanted.
- **Does it duplicate the prose, or link to it?** Duplicating gives a readable
  chapter and two copies to keep in step on re-import. Linking gives one copy
  and a page of `@UUID` references, which reads like an index rather than a
  book. `prose.mjs`'s `data-acks-entry` stamp already distinguishes imported
  text from a Judge's edits, so either can be re-imported safely; the choice is
  about what a reader wants, not what is implementable.
- **Ownership.** Imported book content is app-licensed in-world material. A
  journal is the easiest thing in Foundry to hand to a player, so its default
  ownership is a deliberate decision and not a default to inherit. The shelf
  journal set the precedent: Foundry's default, the creating GM alone.

Not blocked on anything. The journal-writing machinery exists and is proven by
the location journals and the shelf.

## Import speed

A full import re-runs each extraction over its pages on every run. The caches that
exist cover folders, packs, the presence of an imported document
(`importedCache` in `scripts/importer/importing/target.mjs`) and, per call, a book's
extracted pages in the rules-tables step and the abilities update (DECISIONS,
2026-11-13, "A bulk import reads each page once" and "An update pass costs a
write, not a library read", which hold the timings; the abilities step's count
under a burst of writes is not yet measured). Not built: a skip for an entry whose source and extraction are unchanged
since its last import, judged by a stamp on the imported document; one write of
the imported-tables setting per run instead of one per document, which the
tables step makes about fifty times; and book Adventures that are assembled
before their stamp is compared. Time a full run live before choosing between
them.

## The debug window's picker

`cookbookDebug` executes a definition id correctly, but the picker it raises
with no argument walks the per-book cookbooks alone, so a Judge can only reach
a content-cookbook entry — every class, power, skill, proficiency and piece of
equipment, ~800 of them — by typing its id from the console. Offering them
means answering what a picker with two thousand options should look like; a
second grouped select, keyed by content type, is the shape that fits the
dialog it already has.

## An actor keeps whatever the extraction said the day it was imported

Every actor import path asks whether the id is already present and stops there,
so a release that corrects an entry's geometry reaches an existing world only
when a Judge repairs the actor in place (a stat-block monster, a vehicle or an
animal; DECISIONS, 2026-09-24). The
Item side can already carry a withdrawn id forward through the `merged` array;
the actor side compares ids exactly and has nothing equivalent, and there is no
per-document prune for an actor whose id no longer resolves — only the
whole-library removal. What is unbuilt is the pair: an actor-side alias so a
retired id resolves to its replacement, and a dangling-actor sweep beside
`cookbookPruneAbilities`. The 2026-09-09 decision records what was measured and
why the first release shipped a written remedy instead.

## `cookbookImportIds` does not count what was already present

A declined id is named in one warning (`cookbookIdsDeclined`). An id left out
for already being imported is dropped with no notice and no count.

## NPC proficiency tokens the index cannot resolve

An AX3 person's import reports its statline tokens that match no definition. Three of
274 remain, each a name no shipped cookbook defines: a class's name standing
where a proficiency goes (`ax3.npc31`), a variant spelling of a class power
(`ax3.npc30`), and a proficiency no book in the build defines, carrying a spell
list as its specialty (`ax3.npc20`). Each wants a ruling of its own: an alias
authored on the definition it means, a definition, or a documented skip. The
other four were extraction and text-layer defects (DECISIONS, 2026-09-23).

## An NPC description that carries its own statline

`ax3.npc26`'s last description paragraph holds its own statline and the prose
that opens the next column's entry: the description box reaches past the
statline and across the page. The statline itself reads correctly since
`assists.statColumns`; the description flow is its own fix, and whatever
closes it must leave the 2026-09-23 recompile's other entries byte-identical.

## The Judges Journal charts not yet read

Each chart takes the route the 2026-09-23 ruling gives it (rules data with a
RollTable projection, a cookbook RollTable, or a setting table). In order:

2. **The rest of the wilderness chain**, into `encounters`: **climate by
   terrain**, read once something consumes it (the monster sub-tables remain a
   terrain pick, formation DECISIONS 2026-10-09).
3. **Dungeon**: wandering monsters by level as cookbook RollTables carrying the
   monster-level flag the delve draw reads, the level matrix as a setting
   table, and the dungeon chapter's stocking and treasure charts.
4. **Settlement and NPC completions** for the henchmen consumers that already
   exist. The appearance-by-people tables are not yet read; every title is a
   people's name, so an extraction locates it by key (`locateHeadingKey`,
   DECISIONS 2026-11-13).
5. **The sea chain**, which wants a voyage encounter consumer that no feature
   owns yet.
6. **The Judge-only d-tables**: each a small cookbook RollTable.
7. **Treasure and magic items**: every table read from the Judges Journal,
   with the Treasure Tome layered over it and nothing read from core's
   treasure pack (DECISIONS 2026-11-11, "Treasure is read from the Judges
   Journal"). Gems are this wave (see "Variations" above). Not yet: a gem or
   jewelry RollTable that throws each kind on its own die (one still rolls one
   die, its description carrying the legend).
8. **The custom-class, custom-spell and magic-type remainders**, gated on the
   magic work.

Obstacles common to several waves: bands that carry their own dice, two-level
and operator column headers, and chart titles that are printed names, which a
plain-string `locate` would put in source.

## Printed values in the importer's own source

- **Anchors that carry a figure.** `table-extractions.mjs` locates tables by
  strings that include a printed figure (about twenty `locate`/`find` values
  and thirty-eight `labelRe` patterns). A lint gate for the shape, and the
  sweep of the existing ones, are not built.
- **A monster's other senses.** The stat block's Other Senses line is not read,
  so the import leaves a monster's other-senses list empty. Reading the line into
  the list's type, range and note belongs to `transforms/stat-block.mjs` (T-1209).
- **Stat-block words the word tables read short.** `statCells` state the retired
  binders' match set, and a read of the 292 Monstrous Manual and Catfolk entries found
  393 cells left blank or read in part: battle ratings printed as a range, list
  or abbreviation; reproduction's per-interval, multiplied and decimal forms and
  young words outside `YOUNG_WORDS` (young type blank on 76 rows); a training
  modifier or period with a qualifier; trained-value labels joined, shared or
  bounded below (role "other" on 170 rows); untrained figures with no age label;
  vision clauses past kind and range; a spellcasting sentence. Each class extends
  a `text-spans.mjs` table or span shape, then re-drafts the rows it reaches with
  `tools/importer/draft-stat-cells.mjs` (T-1209).
- **Candidates not yet judged.** The importer and registry candidates the
  comment cut raised and no reviewer has read for printed values.
- **`kind.rolltable` ships band edges as section keys.** The template's
  2026-08-15 owner correction ("band edges and modifier values are content
  and need importing") may forbid it. Whether it does is undetermined, and
  nothing has been registered. The treasure wave added no such table
  (DECISIONS 2026-11-16, "The treasure wave runs ahead of the wave order, and
  its charts are registry tables", rejects `kind.rolltable` for its charts on
  this ground).

## The extraordinary variant of a damage-type icon

The text layer reads a damage-type icon as its word (`glyphWords` in
`executor.mjs`) and does not claim the mark's colour, which tells the
extraordinary variant from the mundane. A stat block's attack line is the
exception: its per-segment colours are annotated into the cookbook entry at
compile time (`attacks.colors`), and the segment's `quality` writes the
`extraordinary` mark. Damage typed through any other path, a prose read or a
picture's text, carries the type and never the variant. A template's natural weapons have no
colour to read, and none of the 186 at the 2026-12-01 census is marked; the
rule-derived mark that could have supplied one was retired with the browse-load
importer (DECISIONS 2026-12-09), and a later slice that wants it re-adds the
import together with its reader.

## A monster's lair: what the Encounter field does not reach

The lair or encounter printed after a monster's Spoils is read into its
Encounter field, and a notes block into Notes. The
Lairs & Encounters book's lairs are places (below); the monster book's own are
not. Left:

- **The monster book's own lairs as documents.** The Encounter field stays the
  text's only holder. A Lairs journal of rows waits for routing by kind (owner
  2026-11-13: "Wait for routing"). A lair imported as a place with its roster
  of monsters, its treasure as items, and the monster book's lairs gathered in
  an Adventure of their own is next-roadmap work (owner, 2026-11-13). The
  owner asked whether a lair is a new actor type or an extension of the
  monster group/encounter actor, one that "should link without creating
  duplicates"; the Lairs & Encounters book took the place actor (DECISIONS
  2026-11-13, "Lairs & Encounters is a Judge's book…"), and whether the
  monster book's lairs take the same shape is open.
- **Eighteen entries whose Spoils block yields no spoils field.** The
  executor's `SPOIL_RE` reads a component as one figure of weight and price.
  Seven print a single figure it misses: `giantHill`, `hippopotamus`,
  `lizardGiantGecko`, `rhinocerosWoolly`, `statueAnimatedChryselephantine`,
  `statueAnimatedCrystal`, `galdrtr`. Eleven print a range, alternatives, a
  weight per count or no weight: `draugr`, `wildHuntsman`, `herdAnimal`, five
  human variants, `faerieSprite`, `nymphNaiad`, `manes`. A runtime read of
  those shapes is a slice of its own, not prototyped. Eight more print no
  component and stay empty (`batCommon`, `halfling`, `raptorSmall`, four
  swarms, `wormGiantOverview`).
- **Tables and second blocks on the pages a description runs onto.** The
  tables on p.224 read as run-on paragraphs, and the tables and sidebar on
  p.225 and the head table on p.231 are unread. A second stat block is unread
  on p.28, p.37, p.61, p.183-184, p.196 and p.337.

## A family's leaders: what the Role axis does not reach

The family import reads its leaders, casters and dependants into role cells. Left:

- **A standalone leader template outlives its creature.** Deleting the
  creature leaves its `.leaders` template standing; nothing removes or flags
  it. A delete hook keyed on `leadersOf`, or a repair check listing a template
  whose creature is gone, would close it.
- **A sentence the locators cannot read.** A leader phrased outside the
  shapes `leader-roles.mjs` matches adds no cell, silently. A debug listing
  of each family's prose sentences that name a role and wrote none would show
  which.
- **A throw the ladder arrived after.** Leader cells and grid rows read the
  attack-throw ladder at import, so a creature imported alone before the
  rulebook's tables has no derived throws until it is repaired; generation
  does not read the ladder again. Import Everything reads the rules tables
  first and has no such gap.

### The AXIOMS beastmen (T-0393)

The owner ruled the whole set in (2026-11-04): AXIOMS offered beside the MM as
a source the Judge picks per template or per generation, the MM the default and
the pick shown as provenance, and AXIOMS the only source where the MM prints no
leader. Left:

- **The compendium's other content.** No anchors, register or cookbook entries
  exist for anything past the beastman tables; the AXIOMS move, encumbrance
  and damage columns of Beastmen by Type are not read.
- **Casters and dependants under the procedure.** Shamans, witch doctors,
  drudges and whelps stay printed-only; the procedure derives the three
  warrior ranks.
- **Mounted troops.** The rider rows of RR ch. 9 Beastman Troops print a
  rider's and its mount's figures in pairs; a kit for them needs a rule for
  which half a rider's cell takes and how the mount is named.
- **The kit on the Full Monster Sheet's speeds.** The kit's move reaches the
  system's movement figure, not the sheet's speed rows.
- **The classes.** The AXIOMS custom beastman classes import as ACKS I
  classes (DECISIONS 2026-12-02), one each for the orc, the bugbear and the
  kobold. Not built:
  - **Lone templates for every ACKS I class**: no ACKS I class reads its
    template; a compile path for a lone template block and a 3–18 band comes
    with the first one that needs it.
  - **Races and the builder** for a Judge's own beastman class: the race grids,
    a race value that stacks with the fighting value for attacks only, and a
    race whose experience keeps doubling past the usual cap.
  - **Mystic paths**: a second level counter with its own caster rows. No
    ACKS II counterpart; until it is built the paths are power documents with
    their imported text, granted by a Judge by hand, and casting is not
    automated.
  - **Half-level thresholds** of the paths' apprenticeship.
  - **Natural armour class and per-race encumbrance**: the stone limits and
    the base armour class are page text, not a class field.
  - **Tongues**: each class's own list of bonus languages stays the binder's
    default.
  - **The kobold's four unnamed growth bullets** (CC p. 55, under Small But
    Fierce): a bullet with no run-in name has nothing for a row to anchor on, so
    none is a power document until a locator by position exists.

## Repair in place: what it does not write yet

Repair writes what a fresh read yields over a
held document. Four things it does not write yet:

- **A field the page stopped printing.** Outside a monster's stat paths, a
  repair cannot tell a field the page states as none from one this seat could
  not read, so the old value stays. Each binder would have to declare which
  fields its entry claims to fill, as `REFILL_STAT_PATHS` does for a monster.
- **The equipment annotation layer.** A repair annotates only a held row that
  declares no slots, so a container capacity or ammunition bundle corrected
  there reaches only new documents. Whether a repair annotates every held row is
  undecided (equipment DECISIONS 2026-11-10).
- **Edits to `system` a Judge made.** A repair keeps only the fields each kind
  lists as the Judge's. A read snapshot stamped at import, under a new flag,
  would let it tell an edited field from a stale one.
- **A per-field force.** Only `repair.force` overwrites a set value, so a
  field the Judge set on a market, such as its gate-toll switch, has no way to
  be forced from the book alone.

Rules tables merge. A repair that removed the world layer before re-reading
would undo "a re-read that finds nothing keeps what it had".

## Edits taken: what a repair still leaves

- **A place two books print.** Either side of a pair is joined by its own step
  and a repair does not rebuild the join, edits taken or not. Wanted: a
  rewrite that rebuilds the joined place from both rows.
- **A pregenerated character's grants.** Answered *Write the book over it*,
  its sheet import runs again and its biography is written, but an item the
  import granted that a Judge edited is
  not replaced. Every grant carries the same `minted` flag and no record of
  what was granted, so an edited grant cannot be told from an untouched one:
  replacing one needs a per-item sum written at import, and an item the class
  bind made does not come back while the bind skips a character already at
  that class and level. Its round trip wants a live walk before it ships.

## Overhead token art: what is not built

- **The variant-suffix tier.** Exact folded-name matching leaves the monsters a
  source prints as a variant of the same creature unmatched, counted as no
  match. A tier that strips a variant suffix needs the owner's rule on which
  variant wins when several share a head.
- **Remembering the answer.** Nothing makes a later import or a Rebuild pick the
  overhead token by itself; the Judge presses Apply again. A remembered choice
  is a second writer and a branch in `importArt`.
- **A repair check for a token that names an inactive package.** Uninstalling
  the source leaves a broken path until Restore.

## A book's Adventure in another world

A world compendium is world-scoped, so a second world needs the pack moved by
hand, and its picture needs the same server. Wanted: an export path that
carries the picture, without shipping any of it.

## What the settlement book's register does not yet reach (audited 2026-09-30)

Every keyed place, every quarter's residents section, every list and every
organisation has a row. What has none, by shape:

- **A counted rank a special-encounters list prints without scores** has no
  NPC row; every block with its scores has one, grouped under the quarter's
  special encounters.
- **The two champions of the gladiatorial schools**, whose blocks sit in the
  residents section beside their school's organisation row.
- **Occupants of the keyed interiors** (the special-location writeups) — the
  factions ROADMAP's "People named only in the room-by-room writeups". The
  named persons of the bridge, temple and lake interiors have rows, under
  special-location groups. The old and festival quarters' interiors (AX3
  pp. 87–94, 120–124) have none: their persons and their own ranks (a guard,
  a burglar, a torturer, each with a block), well over eleven blocks across
  more than three interiors, and the unnamed ranks of the bridge, temple and
  lake interiors, wait for a slice of their own.
- **The building tables** (size, type and occupants, occupant tables, style,
  treasure): the printed half of the dynamic-buildings row in
  `docs/formation/ROADMAP.md`.
- **The doing-business page** beyond tolls, duties and the smuggling service:
  moorage, stabling and labour fees, equipment availability, mercantile
  investment, selling treasure. Printed figures with no register kind yet.
- **The appendix's new magic items.**
- **Counts a body's page states in prose** rather than in a strength grid —
  the factions ROADMAP's "A count the page states in a sentence".

## The next books, in order

What each book still owes, in the order it is worth doing:

- **AX2 whole.** Its keyed places, chapter notes (pp. 7-24), two characters
  and plan pins are read. Unread: the timeline (the lower half of p. 8 and pp.
  9-10, a table whose date labels and event lines sit in separate columns),
  33 items on p. 8 and 6 on p. 18 that no note's flow reaches; in the class
  appendix (pp. 164-175), the cult powers, the one college whose block turns
  from a page's left column to the next page's left column past its right
  (`ax2` pp. 173-174), each class's weapon and
  armour training, and the ACKS II conversions.
- **AX2's five items that ACKS II holds under another name** are rows nobody
  builds (the 2026-10-17 pair rule), and no register holds an item pair yet.
  The page's hash and the ACKS II row it reads as: `1mzkfo` to `tt.item952`,
  `9vr7qu` to `tt.item969`, `vdaj7n` to `tt.item1006`, `dgs5ak` to
  `tt.item1118`, `16y2r52` to `tt.item717` (pp. 134 and 138). Each was read
  against the Judge's Journal's row (`jj.item139`, `jj.item135`, `jj.item140`,
  `jj.item153`, `jj.item115`, in that order) and the Tome id taken from its
  `meta.revisedBy`; the page's figures differ from the Journal's in at least
  one (`dgs5ak`'s), so reopen a pair that is judged a different item. A table of them
  waits for its first reader, as the spells' does. Fourteen more items on pp.
  132-138, and one on AX6 p. 50, print under the name the Tome prints and make
  no row either.
- **AX2's five spells that ACKS II holds under another name** are rows nobody
  builds (the 2026-10-17 pair rule). The table from the page's hash to the
  ACKS II row waits for its first reader: `1cutnf7` to `def.spell.createChasm`,
  `w8d20o` to `def.spell.fleshToAsh`, `1ujci23` to `def.spell.infuriateHumanoid`,
  `1orliwj` to `def.spell.summonShadow`, `1tv0tbl` to `def.spell.allure`. It is
  linted as the replacement table is, and read where `libraryNameFor` names a
  spell and where `importSpellsNamed` looks one up (a hash-anchored row is
  found by no printed name there today). The people of AX2's whole import are
  the likely reader; until one reads it the table would ship unused. The last
  pair is the one to reopen if its tradition and level are judged too far from
  the page's.
- **Dungeon maps,** what is left of them. AX4's four plates are scenes with pins
  and links; walls on its p. 27 hall are not built, because the page is a
  freehand sketch the stroke tracer reads as its drawn vines and not its outline,
  nor on p. 26's, whose thin walls need an opening (0.02) at which thresholds 110
  to 140 leave gaps or read the rubble: unmeasured against the 10%.
  AX5's pp. 52 to 55 are scenes with pins:
  the three oblique plates (pp. 52 to 54) are gridless with no walls, scaled
  from their drawn bars (pp. 52, 53) or their printed ratio (p. 54) along the
  drawing's one axis; the page of the tower (p. 55) keeps a nominal scale the
  extraction needs and nothing measures, so its ruler reads no true distance; and
  the tower's floors on p. 55 are insets with lattices fitted by eye, five of
  the six, since the fifth's is too faint to fit. Those five are walled (`hatch`);
  the second's and fourth's stairs are closed blocks, and the sixth's open edge
  is unwalled.
  AX6's plan (p. 56) is walled on a `grid` trace with `partitions`, 230
  corrections, 8% of its 2880 cells. What it leaves: a floor cell the margin's
  ragged edge flips may still throw a stub; the gray band's dark banks, drawn in
  the same black as rock, are read cell by cell and stay ragged, 82 `floor` cells
  opening the band (the schema has no box or line form for floor), which meets
  the crop's right edge walled.
- **AX2's section plates:** `part` scenes of the sections B, F, K, L, Q, R, S
  and T first (the text-free ones), walls by a stroke probe under 10%. A
  DECISIONS entry says first why a plate is not a second scene of the same
  raster, and the scene draws only the anchored image.
- **Military forces** the adventures print, as the factions feature's
  strength grids.
- **The d100 stocking tables** beyond the ruined-building one.
- **Amended terrain multipliers** where an adventure overrides the core's
  figures.
- **Zone results naming a creature inside a sentence:** a drawn row links a
  creature only where the name is whole (the end, punctuation, a parenthesis,
  "and", "or"), after a count or before a parenthesised one, or as a heading.
  A name followed by more words ("2d6 Name lurking in the ruins") and a name
  with no count in a prose row stay text.
- **Adventure links from the sites:** a site that is an adventure's own
  location (25 to AX4, 44 and 46 to AX5, 52 to AX6) opens that adventure's
  document. AX1's (27 and 28) wait with the cross-book layer.
- **Pedantic Demography's other ACKS II posts:** four classes and about nine creatures over ten posts, beside the dinosaurs already read. Which posts, the evidence that each is written for ACKS II, the ones left out and why, and what the build needs are LOCAL-ONLY (`importer/pd-posts.md` on the rules shelf). The classes wait on the class path reading its source, credit and folder per post; two creature posts give a creature no bold heading to find it by; and a later post's creature ids must stay unique across the source.

## AX1's text no row reads

`verify-cookbook ax1` lists the runs of each page that no row claims. Once
the passages, sidebars, room tables, headings and captions are claimed, what
is left falls in two classes:

- **A price list** (p.24). It is a grid of offerings and prices, which is
  content a market or a journal table would carry, and no kind reads it yet.
- **A person's spells, special abilities and equipment** (p.65). The person
  printed as prose before the statistics imports as NPC 11, read up to the
  end of the stat line; the labelled run-in paragraphs after it have no
  compiler path.

Headings on pages whose rows are prose, items or pregens are claimed as
skips by a row on another page (`axAssistSkips` honours a skip's own
`page`), because `compileProse`, `compileAdventureItem` and
`compilePregen` emit no `_skips`.

## What AX1 and AX3 still leave

- **Double doors the box reader misses** (AX1 p12). The two passages between
  corridor and courtyard are drawn in ink lighter than the threshold (a second
  box pass at a lighter cut reads one and adds a false door on a bench), and
  the east gate's upper leaf is not found; each stands as an asserted
  correction. p12 carries 14 corrections against its budget of 12, and the
  fort's p19 plan 13 against 12.
- **Walls on AX3's plans.** The building plans of special locations 25, 11 and
  20 were traced and keep pins only (or none): a stroke trace reads their
  furniture and hatching as walls, hundreds past the corrections budget. The
  underground plans carry no walls. A `stroke` trace at threshold 128 seals 11's
  (opening 0.08), its doors and labels uncorrected; on overlays alone it reads
  most of the outline of 13, 28, 68 and 75 (0.03), 45, 69 and point of interest
  14 (0.02) and part of 25's (0.02). Those of 20, 36 and 50 draw channels in
  solid black, which no mode opens. A wall on any makes `ax3` a source M333
  does not list; tracing one does its whole migration (importer DECISIONS 2026-12-11).
  The city map's streets and gates stay shelved.
- **The rooms of AX3's underground plans.** Their keyed rooms have no place rows,
  so the twelve plan scenes carry no pins and no stair links between an
  above-ground plan and its underground twin.
- **The tables inside AX3's keys** that the keyed areas leave unread, each a
  candidate roll table: on p. 85 the two tables of `ax3.special11-1`, on
  p. 86 the table of `ax3.special11-4`, on p. 118 the table of
  `ax3.special25-1` and on p. 120 the table of `ax3.special25-2`.
- **A character's choice awards.** A character from the page holds its
  class's fixed awards and Adventuring; a choice award needs an answer the
  page does not give, and stays open.
- **The AXIOMS Compendium against the adventures.** `axc` and AX2–AX6 all
  carry 2018, and the owner's 2026-10-28 order places the adventures and the
  AXIOMS issues among themselves but not the compendium among the adventures,
  so a pair between `axc` and one of them is still refused (DECISIONS
  2026-11-13, K9).
- **A sideways grid's duplicate goods.** A good a transposed grid names twice
  is reported by its key, not its printed label: the duplicate report in the
  market-profile step reads `grid.header` only, and a transposed grid keeps
  its printed labels in `grid.labels`. An unmapped good is reported by its
  label.
- **AX1's fort as AX3's site 28.** Site 28 binds onto its market, so it
  builds no place of its own to join, and the fort stands apart until joining
  two places that both stand is ruled.
- **A world copy's notes.** A world copy made before its place joined keeps
  its stamp and its notes as copied, since no step restamps one now, until
  the copy is deleted and brought again.
- **Removing one book of a pair.** Remove Imports for the later book deletes
  the place, and the earlier book's rooms name a deleted parent until its
  places step runs again. Removing the earlier book leaves its id in the
  place's `merged`.
- **A pair's parent in the earlier book's Adventure.** The place is carried
  with its parent in library form, so importing that Adventure into a world
  without the later book's places gives the place a library parent.
- **AX3 places split at a page turn.** Two AX3 rows, one point of interest
  and one person (`ax3.poi61`, `ax3.npc21`), print a table beside the prose
  where their text turns a page, so each still reads that paragraph as two.
  `assists.joinTurns` joins a turn on the row that asks for it, and turned on
  for these two it glues the table's cells to the prose above them. They wait
  for a guard that tells a table from a sentence.
- **The drawings' sister blocks** (AX1 pp.11, 14). The drawing under each of
  two block plans is a scene of its block (`ax1.fort9Map1`, `ax1.fort14Map1`).
  The blocks built to the same plans (`ax1.fort10`, `ax1.fort15-17`) have a
  plan scene of their own and no drawing.
- **AX3's sites for the three later adventures stay unpaired**
  (`ax3.site25`, `ax3.site46`, `ax3.site52`). Each site's page says which
  adventure details it, but that adventure's register rows are its key spaces
  (parts, maps, one map key), and none holds the whole site: a pair would
  rename the site's place after a section's heading and give it no text. It
  waits for a row per adventure that is the whole place.
- **The rest of AX1's ways between maps.** Left:
  - the fort's blocks and buildings to their plans, which mark no single
    entrance;
  - the later book's site that is the first level (`ax3.site27`), on that
    book's region map, to the first level's plan: a link that crosses books,
    held with the cross-book layer.

## The OSR Catgirl: what is not built

Left, each waiting on a kind or a reader rather than on authoring:

- **The tavern's keyed rooms (p27, 1–11)** and the links between its two
  floors. The tavern's text is a journal page with its room numbers inline
  (kind.prose, DECISIONS 2026-10-23); kind.location rows over the two plans
  would give each room a place of its own, once that path reads a key set
  inside a paragraph rather than at a heading. They join the Adventure the
  plans already stand in.
- **Routing a shelf by kind.** A Judge's book's own rows all close; the day
  one of this book's has to stay open to players — an essay, an item written
  per book rather than as `def.equip` — the destination moves from the book's
  flag to the row's kind (the rejected design in DECISIONS 2026-10-18, "A
  mixed book"). Not before: it re-points every folder site in the importer.
- **The items' grants (p24–26).** Built where a row authors specs (DECISIONS
  2026-11-29, "A book item's grants are read into transferred effects by
  authored specs"). Left: a player character's
  claws, ruled (DECISIONS 2026-10-29, "A player character's natural attack is a
  power's row") and rolled (equipment DECISIONS 2026-11-29, "A power's natural
  attack rolls as a weapon built at the roll"), but the class powers still
  carry them as prose: no register row writes the typed `naturalAttack` row and
  the executor has no locator for its die. The daily powers, the searching
  concealment and the consumables stay prose until magic's use flow, charges and
  timed effects exist.
- **The classes' powers.** Each spread's class abilities stay in its
  description; a `def.power` row per ability, awarded at its level, is a
  content row each.
- **A race document.** The five tiers ship as class powers under one group
  and the race's history as a journal page; a kind for a race as a document
  (`acks-extras.race`, which the class builder already lists) would hold
  them together: the requirement line (p7) as its minimum attributes, each
  tier's cost line as a value with the tier's power, the history as its
  description. A content kind end to end — row, compiler, binding — rather
  than a row for a kind that exists.

## The Judges Journal's prepared parties: what is not built

Left:

- **A formation party built from a prepared party.** A party's members live
  in a world-level record keyed by world actor ids, which cannot travel in a
  compendium, so a party is a folder and not a formation party.
- **Folder names from the page.** The folders carry the neutral `Party <n>`;
  the page's own heading reaches only the journal page's text.
- **Mounts and mercenaries as documents.** A member's mount, holdings and
  followers stay text in the write-up.
- **The appendix's own introduction** (PDF p. 451, before the first party) is
  read by no row.
- **A two-line display heading stops `compileProse`'s flow,** so the party
  introductions anchor on their first body line instead of the heading.

## Lairs & Encounters lairs: what is not built

- **Walls and room pins on the plates.** The plates import as pictures on a
  grid; room keys stay in the listing's prose until a reader for inline keys
  is built (the same reader the picture-tables rows need).
- **The plate pointer in a neighbour's notes.** Eight listings' notes carry
  the pointer line of a plate that belongs to the listing beside them.
- **Ordinary warriors and generic crowds.** Compared with the MM's figures
  (DECISIONS 2026-11-14, "A made L&E stat line is paired…"), five lines match and
  are paired; the other rank-and-file of the beastman and demi-human lairs,
  the sized swarms, the variants of a paired creature and the men of a role
  print a figure the row does not and are made from their stat lines. Left
  to a reviewer: the near misses (a printed weapon's damage against the row's
  "by weapon", a label whose occurrences disagree, a row whose attack text did
  not read) and the rows that print a regular and a veteran profile, which
  cannot be compared line against line.
- **A lair list on the monster.** A monster's sheet does not list the lairs
  whose `meta.of` names it.
- **A lair on a hex.** A lair is not placed on a region map's hex or tied to
  the lairs-per-hex procedure.
- **The grid on plates that print another scale.** One plate is drawn in
  miles with a gridded inset, and several plates' bars read about 4 or 5.3 ft
  a square; all take the owner's 5 ft.
- **A lair inset's storeys as levels.** The p. 214 plate's large inset draws
  two buildings with unequal storey counts on one Scene; they are not split
  into levels.

## The Judges Journal's scenarios: what is not built

The scenarios' rulings are DECISIONS 2026-11-13 and 2026-11-14. Left:

- **A key printed on several rooms of one plan is pinned once** (pp. 420,
  421, 422), on the first in reading order; the other rooms carry no pin. A
  place is one token on a scene.
- **Walls on the plans.** No plan is traced.
- **A scenario table's grid.** A table's rows are paragraphs of the
  scenario's notes, read across; the cells' columns are not kept.
- **A line-end hyphen inside a compound** (pp. 421, 422) is kept with the
  space of the line break after it.
- **The extraordinary variant of a damage-type icon**, as on the text layer
  (above): a stat block's correction writes the type and never the variant.
- **An alignment printed as a word** is not read on a stat line.
- **The reading bar names the page by its number in the file**, where a
  citation names the folio.
- **`caps: true` on a picture-read heading** is untried. It might retire the
  re-capitalising corrections on every page; it changes how 77 headings are
  cased, each to be checked on its crop.
- **An unread figure blanks on the Statblock tab alone.** The monster sheet's
  rail, band and edit-tab inputs still show core's value for a figure the
  extraction left unread, and an unread armour class, movement or experience is
  recorded and drawn nowhere. A blank row still rolls against core's value,
  and a figure a Judge types that equals the held value stays blank. No
  shipped row leaves a figure unread.
- **Stat-line shapes no shipped line prints:** an experience figure with a
  thousands separator splits the stat tail; a movement field that opens with a
  colon and no label keeps the colon; a damage of two rolls joined by a plus
  with a throw between them reads as a second routine; a counted list after
  the first routine gives its first name to the rider before it.
- **The authoring kit** (`tools/importer/ocr-kit.mjs`, never shipped): `score`
  ignores one-letter words; `stat` reports unmatched word boxes on a line a
  correction re-tokens; `whole` misses a heading on one page; `propose` merges
  a framed box with its neighbours.

## Landed code that waits for the per-book cleanup

A book's importer code belongs in `scripts/importer/books/<id>/` (DECISIONS
2026-11-17, "An ACKS book's importer code lives in its own folder, and the silo
gate counts what is left"). What landed before it is mixed into shared files
and moves at the owner's cleanup, not before. `analysis/eslint-tree-suppressions.json` counts the `book:` rows and `.book`
tests by file (`no-restricted-syntax`, each to shrink to nothing); the
declarations that carry a book's print facts without one are listed here:

- **The Treasure Tome's `over` layering** (`extraction.over`, read by
  `readPlainTable` and listed by `extractionLocates` in `tables-binding.mjs`): a
  table's Tome read laid over its Journal one. It is engine in shape and keyed
  to a book pair by its extractions; a per-book merge has no `over` form, so it
  moves with the Tome's extractions.
- **`table-extractions-treasure.mjs` and `table-extractions-magic-items.mjs`:** the
  Journal's and the Tome's treasure and magic-item extractions, their `tt` and `jj`
  rows interleaved. Each table moves to the `books/<id>/` of the book that
  prints it; the geometry builders `bandGrid` and `segment` stay engine.
- **`resistanceProse` and `squeezingProse`** are Revised Rulebook extractions
  in shared files that belong under `scripts/importer/books/rr/`.

## The Tome's magic items (after the compile half)

- Seeded rows: the pilot name pass, then `census-rows seed --verdict` for the pilot
  and each batch, with `census-rows check` clean and `verify-cookbook` run on its
  pages.
- The Tome as a Judge's book (`judge: true`): it changes the shelf every Tome import
  lands on, so it waits for the owner (the Tome's items now go to the open line's
  Item pack).
- The roller card's link to a linked row's item (`item.uuid` is already in the
  result): waits on `/design`.
- The report of table rows with no entry (a reviewer adds an `alsoKey` or records
  that the row prints none), per list.
- A magic item's rarity waits on the markets ruling; the cursed mark and the card
  link wait on their designs. The owner's question is open: with the Tome
  open, do markets price and stock magic items from its rarity- and
  type-keyed market tables? The recommendation was yes, as a later markets
  slice. The counter, rated moderate: a world's prices shift the moment a
  book is connected.
- **A "+N" reaching a roll through core's fields.** The import would write
  `system.bonus.attack`, the damage formula and `system.ac.value` from a
  per-entry located value over the base row a register `base` key names. A
  `magicBonusParts` source in `equipment/printed-layers.mjs`, registered
  beside `masterworkBonusParts` through lib's `registerItemBonusSource`,
  would carry the typed part. Worn grants and "vs X" bonuses on
  equipment have no binding; a book item's authored grants are the built case
  (DECISIONS 2026-11-29, "A book item's grants are read into transferred
  effects by authored specs").

## A book's pictures as world art: what is not built

Not built:

- **Pairing the pictures of each later S6 batch.** v1 rows the Tome's faces
  on PDF 60-95 only. Each later batch pairs its own pages: census ordinals, a
  reviewer's verdict (`census-art.mjs --verdict`), the `BOOK_ART` rows, a
  refreshed cookbook stamp and a green `check-book-art.mjs`. PDF 96-128 holds
  21 candidates, 9 of them soft-masked: the first rows to need alpha in the
  client, so that batch walks one soft-masked picture on a card and checks
  its transparent area stays transparent. PDF 129-288 holds 102.
- **The label extension.** `label: {doc, table, row}` would key a face by a
  table row's label (gem, jewelry and special results), resolved at import
  from the stored WORLD document so the label never ships. No v1 picture
  needs it; special faces wait on it.
- **Backs per band.** v1's two backs are band null. `treasureArt` already
  reads the pool at the band first (`backSteps`); only rows are missing.
- **The picture as the magic item's own `img`.** The registry holds each
  face's path, so `magicItemData` could write it. It changes every Tome item's
  picture on sheets and inventories, and `REPAIR.magicItem` would need a
  held-edit rule for `img`; it waits for the owner (DECISIONS 2026-11-19, "A
  book picture is selected by its placement and verified by its size; one
  `bookArt` table per book").
- **More crops per kind.** v1 keeps one crop per lookup key (`lookupKey`), so
  the rest of the survey's 10 texture regions stay out. Several per kind needs
  a variant pick, in lib or on the card.
- **Vignette from attributed open art.** Neither book prints a transparent
  dark fade, so `treasureArt` answers null for `vignette`. An openly licensed
  file referenced by path, its licence on the row (`licence`), is the
  fallback the ruling names.
- **`check-book-art.mjs` on `placementAt`.** The gate keeps its own
  `placementsAt` with `BOX_SLACK`, the same 2 pt edge test as `extract.mjs`
  `placementAt`, but returning every match so it can tell none from two.
  Calling the shipped function (or one that shares its test) keeps the gate
  and the import from drifting apart.

## Monster special components (the MM harvest), partly built

The owner deferred this on 2026-11-19: "Defer, the MM imports already partially carry that data, and those need a full audit in general that I will dedicate a full pass to." On 2026-11-28 (T-0487) the owner ruled that the chapter-level figures are imported now and the procedure comes after the audit ("All recommended"). Left:

- **Per-monster components.** The catalogue that follows those pages (a monster's components, their values and associated spell effects) waits for the owner's audit pass, which first decides what the existing monster imports already carry, so the harvest does not import it twice.
- **Prerequisites read as rules.** The `prerequisites` rows keep each type's wording as printed. The page prints alternatives, ranks totalled across two proficiencies, a specialty and a body-state qualifier, and none of it is read into fields.
- **Monster types as printed.** The `parts` and `prerequisites` keys are slugs of the whole printed label, brackets included, and are not folded onto `MONSTER_TYPES`.
- **Kinds spelled alike.** `harvesting.freeParts` names the kinds any adventurer may take in the sentence's words and `parts` labels them in the grid's; the two do not spell a kind alike, and no alias is built.
- **The identify target.** It is printed in the Revised Rulebook's proficiency entries (and RR ch. 4, Metamphora, is not read either), not on the MM pages, and is not imported.
- **The procedure.** Who may harvest what, time, storage gates and identifying are scene-search's S7b and the formation turn plan. `lib/harvest.mjs` is not on the `lib` namespace, since nothing reads it yet.

## Adventure maps taken out on demand: what is not built

- **Zones across closed books.** A zone on another book's map reaches a shelved
  map only when that book's Adventure is written again with both books open.
- **A teleport hook.** Whether one can act before core's teleport runs is
  unverified; a teleport into a shelved map goes nowhere until it is taken out.

## A map's lights: what is not built

- **Reading the mark.** A light is a page point written on its map's scene row;
  nothing reads a brazier, hearth, torch or glowing mark off the page around a
  seed, so a map has lights only where they were pointed.
- **Maps not swept.** Pointed so far: AX1's two dungeon levels, room g on its
  fort19 plan and F on fort24's, and C19 on AX6's plan. Every other room and
  map is unread.

## The official ACKS I conversion: what the Custom Power Index does not yet give

- **Levels for the Chosen's and the Elven Courtier's appended powers.** Both classes' own pages (HFH, PC) print each power's level in a run-in heading; a position read of those headings would replace "level unresolved" on the awards the Index appended. Every appended award is level 0 until then.
- **Brackets that name a group.** A bracket naming a people ("Elves", three entries) or a cult-specific Elven Cultist (fourteen entries) matches no stored class by name; whether the group reaches the elven classes is the owner's, and no group-to-class table is built before the ruling.
- **The Custom Drawbacks (JJ p. 331 on)** close with the same bracket form and are not read; none of their brackets names a class a world holds.

## The importer ratchet: what its diff rule cannot see

- **A `"*"` scene row cannot shrink by id.** `check-ratchet.mjs`'s `touch` rule widens a `"*"` or `null` base through `universe`, which reads a cookbook's `entries` and not its `scenes`, so a row serving a book's maps, zones or links as `"*"` (M318) can only lose that book whole, so the change that reaches one of those symbols moves that row's every book to a transform (importer DECISIONS 2026-12-11), and `universe` reading scenes as well is what would let a row narrow by id.
- **A row shrinks on falling reads alone.** `touch` refuses only where the symbol changed and its reads did not fall and no source left (`check-ratchet.mjs`, the `readsDown` test), with no transform asked for, so a read moved into another listed reader or into an adapter file with its row following passes the gate. Probed 2026-12-10 (T-1139 HT-7, HS-2).
- **A deleted symbol is never judged.** `follow` answers null for a symbol with no successor and the touch loop skips it, so deleting a listed parser and pointing its caller at lib's passes. Probed 2026-12-10 (CD-17).
- **An unaudited row is re-stated on the change's word, and dead code stays while its symbol stands.** A row whose `sources` are null or `{"*": "*"}` (every book the cookbook holds) may be filled or re-stated, unjudged, in a change that leaves its symbol alone, so the reviewer holds the books it names to the code (a row's `reads` label is re-stated on the change's word the same way, and the reviewer holds it to the code); it then leaves as its reads fall, and a source row that counted reads or was never audited, whose code reads nothing on either side, leaves at once (`misread` in the touch loop), an audited row at no reads or a row that also reads records never.
- **A word pattern in a file that holds no row is not seen.** `check-ratchet.mjs` parses only the files a change adds and the files that hold a row, so a word-bearing pattern added to an existing unlisted file (a transform, `text-spans.mjs`) passes the gate. No suite covers `check-ratchet.mjs`; `tools/validate-extra.mjs` runs it.

## JJ's region places: what the places do not yet carry

- **JJ's paragraphs about places (p190–p194).** The number paragraphs on p190–p191 and the sentences on p194 are read by no row; a JJ place carries its name and its citation, and an AX book's text beneath. Each paragraph needs a row read at its position, proven against the reference copy at compile, and the `meta.unique` of the AX3 rows that pair with it recounted.
- **A lair's monster from p193.** The lair table names a monster for each row; a JJ lair is a place with no lair link until a row reads that cell into the lair flag (`meta.of`, `lib/lair.mjs`).

## Region 1 Map: what is not built

- **Features from the map, read by position.** The owner, 2026-12-04: "the goal is not to interpret the map at runtime, the goal is to understand the map now to give the runtime simple instructions of how to create the correct features from the map plus non leaking instructions"; "OCR is encouraged to fill knowledge gaps"; "Draw roads based on what's available."; "no hashes, position only is fine, modified inputs are up to user, not supported or blocked". Left:
  - the region's hint and place names read at their positions, with no box hash (`terrain-keys.mjs` `readHint`, `text-spans.mjs` `readNameSpan`), each named hint row carrying its name's position in place of a key;
  - rivers, coasts and roads drawn on every base that decodes, with the books' sentences only naming them;
  - areas no held book keys painted from the map's own marks, so a world with the Judge's Journal alone keeps the north-centre forest and the southern hills;
  - label rows read from the map's picture for the names no held text prints: three rivers and a lake.
- **The Judge's Journal's realm and territory maps (pp. 208–211).** The owner, shown the stage maps: "Seems like all layers hold information that needs compiled"; and on one worked example standing as the territory: "The prose suggests this is the canon of the territory". Every stage is compiled, including stages no module layer shows yet.
- **Overlays on the region (optional).** As hidden tiles on Region 1 Map: AX1 p76 for every seat, and AX1 p33 and the Judge's map file for the Judge. Waits on the wall kit's cover row, which writes the first Tile.
- **AX1 p6's river and roads.** Read through the region's stated lines, with covers from the wall kit's cover row once it exists.
- **Not walked live:** a map file placed by hand (no file was held); the flood fill and a map-file base; a river keyed by AX6 or AX1 alone.

## What auditing a proficiency row still works around

- **`dump-entry.mjs` reads no proficiency id.** It takes the book from the id's prefix, so a `def.prof.*` entry is dumped through `audit-dump.mjs` or `executeEntry` instead.
- **A ruledata extraction without a section bound.** `table-extractions-disguise.mjs` anchors each cell on a phrase unique on this printing's page; with no `section` bound, a reflowed printing could match another entry's phrase first.
