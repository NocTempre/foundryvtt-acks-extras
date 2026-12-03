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
- 2026-10-22 — [The treasury row stands empty until the month writes it (2026-10-22)](DECISIONS-through-v11.14.5.md#the-treasury-row-stands-empty-until-the-month-writes-it-2026-10-22)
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
