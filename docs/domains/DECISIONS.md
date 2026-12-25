# Domains — decisions

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-10-17 — [A domain is an actor, built in three waves (2026-10-17)](DECISIONS-through-v11.14.5.md#a-domain-is-an-actor-built-in-three-waves-2026-10-17)
- 2026-10-17 — [A line is a rate or a total, on each side (2026-10-17)](DECISIONS-through-v11.14.5.md#a-line-is-a-rate-or-a-total-on-each-side-2026-10-17)
- 2026-10-17 — [An unset figure stays out of every total (2026-10-17)](DECISIONS-through-v11.14.5.md#an-unset-figure-stays-out-of-every-total-2026-10-17)
- 2026-10-17 — [Vassals are actors or summary rows (2026-10-17)](DECISIONS-through-v11.14.5.md#vassals-are-actors-or-summary-rows-2026-10-17)
- 2026-10-17 — [Holdings are places by reference (2026-10-17)](DECISIONS-through-v11.14.5.md#holdings-are-places-by-reference-2026-10-17)
- 2026-10-17 — [A held place survives the prune (2026-10-17)](DECISIONS-through-v11.14.5.md#a-held-place-survives-the-prune-2026-10-17)
- 2026-10-17 — [A printed classification word is mapped at import (2026-10-17)](DECISIONS-through-v11.14.5.md#a-printed-classification-word-is-mapped-at-import-2026-10-17) — verified 2026-11-30 against RR p.338: the older edition's third class word, and the short forms a vassal row prints, map to outlands, borderlands and civilized; any other word gives no class (importer DECISIONS, "2026-11-30 — A domain record is a register row read into a domain actor")
- 2026-10-22 — [Wave 2: the sheet in the character sheet's frame (2026-10-22)](DECISIONS-through-v11.14.5.md#wave-2-the-sheet-in-the-character-sheets-frame-2026-10-22)
- 2026-10-22 — [A promoted vassal row keeps every figure it held (2026-10-22)](DECISIONS-through-v11.14.5.md#a-promoted-vassal-row-keeps-every-figure-it-held-2026-10-22)
- 2026-10-22 — [The pickers offer the system's people and the realm's domains (2026-10-22)](DECISIONS-through-v11.14.5.md#the-pickers-offer-the-systems-people-and-the-realms-domains-2026-10-22) — qualified by 2026-11-29 "A domain's sheet and writers follow the seat's ownership": each picker lists only what the seat can see (limited or better)
- 2026-10-22 — [A place and an organisation refuse a dropped domain, through the api (2026-10-22)](DECISIONS-through-v11.14.5.md#a-place-and-an-organisation-refuse-a-dropped-domain-through-the-api-2026-10-22)
- 2026-10-25 — [Territory on the map: a hex is painted into a domain (2026-10-25)](DECISIONS-through-v11.14.5.md#territory-on-the-map-a-hex-is-painted-into-a-domain-2026-10-25) — qualified by "2026-11-16 — Paint is a core grid shape per value" (docs/battlemap/DECISIONS.md): the layer is the same, but the painted cells are the region's core grid shape and no `domainHexes` flag
- 2026-10-25 — [Territory rows from the map (2026-10-25)](DECISIONS-through-v11.14.5.md#territory-rows-from-the-map-2026-10-25)

## 2026-11-29 — A domain's sheet and writers follow the seat's ownership

**Ruled** (the owner: "follow foundry permissions, don't invent new ones"; a player is blocked, a Judge warned).
A seat that owns a domain edits its sheet; one that does not reads it. `setLiege` asks that the seat own the
vassal it writes, `hold` and `release` the domain, and `promoteVassal` and `foundSettlement` the domain and the
right to create actors (`ACTOR_CREATE`); the Promote and Found buttons are drawn only to a seat with it. A seat
that creates an actor is its OWNER, stated in the create data. Example: a player granted OWNER on a barony sets
its ruler, holds a village and edits its ledger lines; without `ACTOR_CREATE` that seat does not see Found.

**Stays the Judge's, as what the seat is not shown:** the Judge's notes, a hidden holding (never drawn, never
written, restored from stored whatever a submit names), the Hidden and Revealed columns, a land value not
revealed. A seat that is not the Judge's sums only the holdings it sees, so its families and ledger differ from
the Judge's by the hidden rows; a place held elsewhere is refused without naming the domain.

**Rows are matched by id,** holdings included, so a Judge's add or removal between a seat's render and submit moves
no other row; a row written before holdings had ids is matched by index until a sheet next writes it. No migration.

**Rejected:** a module permission or per-feature seat setting (Foundry's ownership is the answer). Cost: an
owner's and the Judge's totals differ while a holding is hidden.

**Supersedes** "The wave-1 sheet is the Judge's" (2026-10-17, archived), whose reason (rows written by index) is
gone.

**The character sheet's domain page (PDF) follows the same rights.** An import writes a domain its seat owns, or
makes one where the seat may create actors (as its OWNER); a seat that owns neither is refused in a line that names
no domain, and the export reads only a domain the seat owns. For a seat that is not the Judge's the page is laid
over what the seat is shown: the hidden holdings are left out of every figure the page writes, matches or checks,
a land value not revealed is neither read, printed, matched on nor overwritten, and each comes back as stored.
Rejected: matching a page row on a land value the seat is not shown, which would tell it by whether a row was added.
**Also:** a place this domain holds only by a hidden row is refused to a seat that is not the Judge's in the words
for a place held elsewhere, and is not released by it; a vassal list names, and the tribute sum counts, only domains the seat can see (limited or
better); a painted hex is kept into a territory row by its id, not its place in the list.

## 2026-12-03 — The ruler's and the liege's names follow the link (T-1162)

**Ruled.** The orchestrator, on the owner's "follow Foundry permissions, invent none" and the Q4 yes (the liege is treated as the
ruler is): while an actor is linked as ruler, or a domain as liege, the Overview's name field shows that document's current name
and is not typed in; clearing the link blanks the stored name (`setLiege(domain, null)` does it for every unlink, a vassal's
release included, since a name left behind still made `hasLiege` and the tribute owed true). The Realm tab and the PDF export read
one answer, `rulerNameOf` (the linked actor's name, else the record's word), where they read the two in opposite orders.

## 2026-12-24 — The month is worked out from the imported tables and run from the Ledger

**The owner:** "Build out the infrastructure for the missing procedures and then make them work too", and on every
automated figure, "the user should always have the option to edit the inputs and the final result". The rest is the
session's.

**Ruled.** A ledger line with nothing typed is worked out from the `domain` tables; a typed one stands. **Run the
month** follows RR 338-352: revenue, expenses, treasury, growth, morale. A click runs it; a right click opens every
figure. The month's inputs are fields of the record, and each run leaves a row.

- **Settlements grow apart from the peasants**: each population rolls its own dice, and an investment in settlement
  goes to the largest.
- **Growth stops at the limit.** Families over it already are not expelled.
- **Tribute is reckoned by the formula, not the nearest row of the table** (RR 343), and tribute in is this month's.
- **Bandits' take is a line of its own**, so a Judge can clear it.
- **The prestige shift for elven and dwarven domains** follows the land's People field; a typed one stands (RR 340).
- **Running a month twice asks first** and is not refused.

**Rejected:** a claim and a resume by month index. One update writes the row and the coin together, so a month cannot
have one and lack the other; the settlements' families are written after it.

**Supersedes** "The treasury row stands empty until the month writes it" (2026-10-22, archived), as it foresaw.

## 2026-12-24 — Favors and duties are rolled by their own press on the Realm tab

**The session's**, under the owner's words quoted in the entry above.

**Ruled.** **Roll a favor or duty** rolls the imported chart (RR 345-347) and adds a row to the domain's favors or
duties. Everything the row does is a field of it: its gold, how it is paid, whether it counts as garrison, whether it
lasts, where it ends. A hand-made row works the same, and the month's run reads only the rows.

- **It is a press of its own**, not a step of **Run the month**: the roll opens a month (JJ 97-99) and the ledger closes
  it, so a duty laid now is paid in that month's run.
- **A revocation ends the latest** favor or duty; a revoked loan comes back to the treasury.
- **Loyalty rolls are told, not rolled.** The card counts the duties free of a roll and names the modifiers; its button
  opens the henchman loyalty roll where the ruler is one.
- **A favor of a kind the rules count once is counted by its label.**
- **A loan is tested in the month's run** against the ruler's Charisma, and its die is a figure on the board.

## 2026-12-24 — Monsters that come to a domain have a tab of their own

**The session's**, under the owner's "Build out the infrastructure for the missing procedures and then make them work too".

**Ruled.** The **Encounters** tab throws for the monsters that enter a domain (JJ 101-105) and keeps a row for each group.
Every figure of a row is a field, and a group added by hand works the same.

- **The tab is the Judge's**, and its cards go to the Judge: a ruler learns of monsters by reconnaissance.
- **One press goes through to the creature**: the days since the last throw, the rarity, the terrain's draw, the number and
  the purpose, by the tables the wilderness encounters already read.
- **An undermanned domain counts as worse land by its own ledger**: garrison spending or stronghold value under what the
  tables ask. The Judge's own word stands over it.
- **The ruler knows the ground.** The reconnaissance board opens with that modifier for the ruler and against the monsters.
- **Pillage writes the domain at once** and rolls the morale the page calls for, instead of leaving a mark for the month.
  The families the reduced stronghold no longer secures leave in the same press.
- **What a group does next is said, not done.** The line names the act; the Judge presses **Pillage** or fights the battle.

## 2026-12-24 — The campaign month is a block on the Realm tab — SUPERSEDED IN PART 2026-12-25

**The session's**, under the same ask as the entry above.

**Ruled.** The sequence of a campaign month (JJ 97-99) is a table on the Realm tab: a row for each domain of the realm, a
column for each stage, and the presses the domains already had. No window was made for it.

- **The order is shown, never held.** Any press may be made at any time.
- **A realm's months are counted before any is written**, so a lord's tribute reads what the vassals paid before the run.
- **A vagary of recruitment is rolled and dated**, and its effect is left to the Judge: most of the entries ask for a choice. (Superseded 2026-12-25.)
- **Hijinks, wages, investments and markets stay in their own windows**, which already keep their months.

## 2026-12-24 — A ruler's entourage is worked out from the Overview tab

**Built** (JJ pp. 249-251), for the same order as the NPC party (`docs/formation/DECISIONS.md`): the press posts a card with the court the ruler's level calls for, and the card's button makes its people.

**Chosen in the building, not by the owner.**

- The income is the domain ledger's, and the page's for that level where the ledger has none.
- Nobody is enrolled as a henchman by the button: a person is dropped on the ruler's roster by hand.
- Where the page gives two courts for one level, the lesser is the default and the other is a pick on the board.

## 2026-12-24 — A realm is planned from its ruler's Realm tab, one tier at a time

**Built** (JJ pp. 197-209), for the owner's words "Build out the infrastructure for the missing procedures and then make them work too": the press fills in what the domain has not recorded and lists the vassals it lacks as summary rows.

**Chosen in the building, not by the owner.**

- One throw at most: how many vassals, where neither families nor hexes say. The rest follows from where the realm lies in the page's ranges, and the vassals share evenly what their lord does not hold.
- What is recorded is never changed, so a second press adds only what is missing.
- One tier to a press. The board can make each new vassal a domain with rows of its own.
- A principality or larger has the capital's families to a hex on its ruler's own land; the rest of the realm has the top of the frontier's range.

## 2026-12-24 — A construction project is kept on its place

**Built** (RR pp. 174-177) on the place's sheet: a ship or an engine is built where no domain is. **Chosen in the building, not by the owner:** a limit the project is past is a warning, never a block; a press works the days since the last one; wages are counted and taken from nobody's purse.

## 2026-12-24 — The land says its kind and people, and a better classification is offered

**The session's.** A classification earned (RR 340, 354) is offered by a button on the Judge's card, since the road to a town is only what a hand ticked. A clanhold counts as outlands whatever is typed (RR 353).

## 2026-12-25 — The domain window is grouped, one subject to a page

**The owner**, of the first drawing of a month's page: "This doesn't follow the design rules yet", "Too much vertical stacking, not using enough tabs to organize etc". That is the new evidence against the seven long tabs.

**Built.** Seven groups at the side with their tabs on top (`lib/tab-groups.mjs`). A page holds one subject and shows its controls without scrolling at the size the window opens at. The campaign month is the tab Realm month, and the entourage's press is on People.

- **A figure stands once.** Families, hexes, the stronghold's worth, income and the treasury are in the frame and on no page (superseded in part by [2026-12-25](../lib/DECISIONS.md): only the picture, the name and the figures of play stand over the tabs).
- **This month lists only what waits**, so a domain in order has an empty list. It is worked out at each draw and stored nowhere.
- **Rejected:** a separate window for the month, since the ledger's figures are changed in the same sitting.

## 2026-12-25 — How a ruler gets land, and what it does to the domain when neglected

**Built** (RR pp. 337-342, 350-351) for the owner's "single hex domain manager". **Chosen in the building, not by the owner:**

- A land value is rolled when the land is taken and shown to the Judge alone. A survey writes what the surveyor believes; the first revenue reveals the truth. A hired surveyor throws where the ruler does not know the craft.
- A false survey throws the value again, and moves it by one where that would be the truth.
- Land already ruled is classed by the Judge; land bought or settled follows the distance to a city.
- Unpaid upkeep is kept on each structure as what it has lost, so the cost typed is never changed and the loss can be typed back.
- Wages of a building come out of the holder's treasury, which may run into debt as a month may leave it. This replaces "taken from nobody's purse" (2026-12-24).
- Bandits are counted from morale and never stored. Only the months they have stood and a challenger are.

## 2026-12-25 — Every vagary is thrown when the page says, and its result carried out

**The owner's ask**: "Don't forget vagaries automation". It supersedes, in the entry on the campaign month, the line that
left a vagary's effect to the Judge: the owner asked for the automation.

**Chosen in the building, not by the owner.**

- One mechanism for the three tables (JJ 111-117): one throw, one card, one record of what is in force, kept on the domain
  or the army and changed in the Vagaries window.
- A result's own throws are made at once. What a hand can undo is written: a figure in force, a unit at rest. What adds,
  takes away or kills is a button of the card.
- An army is thrown for once a hand says it is on campaign or in a siege; nothing guesses it from the map.
- A bidding war raises the cost by the percentage, as the sentence says (JJ 112, `jj-p112-bidding-war`); the figure is a
  field.
- War's defection and desertion (JJ 114) name a morale roll and give results of the loyalty table: the lowest morale throws
  first, on the loyalty table, at its loyalty.
- What the vagaries of battle do to the ground (mud, debris, speed, cover) is told on the card and played by hand.

## 2026-12-25 — The vagaries of peace are thrown with the month, off until asked for

**The owner's ask**: the article's vagaries "likely need rolled into the domain manager".

**Chosen in the building, not by the owner.**

- They are a fourth kind beside recruitment, war and battle: the same throw, card, record and window. No second mechanism.
- The switch starts off, since the article is extra material and no rule of the books.
- One is thrown as a month is run, for the month that opens, so its effect on land value and on the next morale roll falls in
  a month still to be run. The month just closed says whether the ruler recruited.
- A change to base morale or to morale rolls counts while its row is in force; one for the next roll only is a field of the
  open month. A row whose time is up stays until the month it counts in is run.
- "So many per hundred families" is one throw, taken as a share of the families there are.
- A prophecy throws what it foretells at once and shows the Judge, since a prophet hints at it; the next throw brings it.
- A crop failure is remembered for a year; the date is the Judge's to change. The domain's level is the lowest whose personal authority is not negative.
- The court is the ruler, henchmen and specialists on record without those who rule a vassal domain. The Judge names others.
- By hand: where a plague spreads, an inquisition, the hijinks of those who come, a sage's fee, a trade shift that ends its
  opposite, structural hit points, and the terrain of a hex, which no tract records.

## 2026-12-25 — Rulers, lieges, places, vassals and raiders stand in sockets

**The owner's ask**: "why is everything a form instead of sockets?", and of the thirteen windows that typed things in, "Redo them all".

**Chosen in the building, not by the owner.**

- One wiring for every socket that takes an actor (`scripts/lib/actor-socket.mjs`). Its plus opens Foundry's own Create Actor
  window, so no window makes an actor in a form of its own.
- A name with no document behind it is kept and marked, never dropped and never guessed at: an import writes such names, and
  a hand fills the socket when it has somebody to put there.
- A holding known by name becomes a place with the families and the market class its row held. A vassal's line gives way to the
  domain dropped on it after a question, since the line's figures go with it.
- Rejected: a typed name beside an empty socket. It is the form the owner turned down, under another label.
- The stronghold's structures were left as typed rows here; the entry below makes them items.

## 2026-12-25 — A stronghold's structures are items of their own kind

**The owner's pick**, on a drawing and a card that named the new kind: "Yes, as drawn".

- `acks-extras.structure` is an item a domain holds. No kind there was fits: gear has a weight and no armor class, a door is
  for forcing open, a variation changes another item.
- Nothing converts. Structures an earlier version stored as rows are gone from the page and stop counting until they are
  added again or the domain is imported again. The card said so.
- `system.structures` reads the items as the rows it always answered, so the month, a siege, a peace and the realm plan ask
  what they asked before. Their writes go through `writeStructures`, which never takes one away.

**Chosen in the building, not by the owner.**

- The structure's window stands its numbers two to a row, with **How many** among them. The approved drawing had one to a
  line and that one beside the picture, which the owner's rules on stacking and on what stands above the tabs refuse.
- One item stands for as many as are alike; its units and structural hit points are for each, its cost for all, as the
  record sheet prints them. A cost of the rulebook's list is for the one it makes.
- A dropped structure is a copy, and the copy is no building work of its ruler's.
- The rulebook's structures (RR 132) are made as items when the tables are imported, so the list has something to offer. A
  capacity printed as a range gives its first figure, with the printed cell in the note.

## 2026-12-25 — A charter of monopoly is a favor, and a vassal is measured against its lord's trade

- The charter's goods, holder and typed figures live on the favor's own row. Ending the favor ends the charter, and a market
  asks at each trade, so nothing in a market goes stale.
- It counts in every market of the holder's domain and of the vassals below it. Two charters over one market are one monopoly
  at the better of each figure, never both.
- RR 346 bars a grant when "his lord" gave the good away. That can be read as the same lord or as the lord's own lord. Both warn.
- A clanhold vassal can be granted none (RR 354). A chieftain can still grant one to a vassal who is no clanhold.
- Each of these stops a player and asks the Judge. **None of these readings is the owner's.**
- The distance of RR 347 runs along a listed route or a drawn road or river to a place the vassal holds. Only with neither is
  it the straight line. The range is that of the lord's largest settlement by families, over every domain the lord rules.
- A henchman's loyalty is their own whatever the distance, and a senate's figure stands for both (RR 355).
- Rejected: writing the worked loyalty into the vassal's domain. It would go stale when a road is drawn or a town grows.
