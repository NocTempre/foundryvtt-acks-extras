# Domains — decisions

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force


- 2026-10-17 — [A domain is an actor, built in three waves (2026-10-17)](DECISIONS-through-v11.14.5.md#a-domain-is-an-actor-built-in-three-waves-2026-10-17)
- 2026-10-17 — [A line is a rate or a total, on each side (2026-10-17)](DECISIONS-through-v11.14.5.md#a-line-is-a-rate-or-a-total-on-each-side-2026-10-17)
- 2026-10-17 — [An unset figure stays out of every total (2026-10-17)](DECISIONS-through-v11.14.5.md#an-unset-figure-stays-out-of-every-total-2026-10-17)
- 2026-10-17 — [Vassals are actors or summary rows (2026-10-17)](DECISIONS-through-v11.14.5.md#vassals-are-actors-or-summary-rows-2026-10-17)
- 2026-10-17 — [Holdings are places by reference (2026-10-17)](DECISIONS-through-v11.14.5.md#holdings-are-places-by-reference-2026-10-17)
- 2026-10-17 — [A held place survives the prune (2026-10-17)](DECISIONS-through-v11.14.5.md#a-held-place-survives-the-prune-2026-10-17)
- 2026-10-17 — [A printed classification word is mapped at import (2026-10-17)](DECISIONS-through-v11.14.5.md#a-printed-classification-word-is-mapped-at-import-2026-10-17)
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
gone. The character sheet's domain page (PDF) still refuses a player's seat; it follows.
