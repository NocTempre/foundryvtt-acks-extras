# Locations — decision record

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-09-20 — [A sheet LISTS a place it is standing at; reach decides only whether it accepts a deposit (2026-09-20)](DECISIONS-through-v11.14.5.md#a-sheet-lists-a-place-it-is-standing-at-reach-decides-only-whether-it-accepts-a-deposit-2026-09-20)
- 2026-08-06 — [Leaving something at a place needs reach; taking it back does not (2026-08-06)](DECISIONS-through-v11.14.5.md#leaving-something-at-a-place-needs-reach-taking-it-back-does-not-2026-08-06)
- 2026-08-05 — [A vault can be asked for, not only earned (2026-08-05)](DECISIONS-through-v11.14.5.md#a-vault-can-be-asked-for-not-only-earned-2026-08-05)
- 2026-08-05 — [A place's notes answer to ownership, not to the Judge's seat (2026-08-05)](DECISIONS-through-v11.14.5.md#a-places-notes-answer-to-ownership-not-to-the-judges-seat-2026-08-05)
- 2026-08-05 — [Occupant and special-hire `notes` stay: they are write-only, not dead (2026-08-05)](DECISIONS-through-v11.14.5.md#occupant-and-special-hire-notes-stay-they-are-write-only-not-dead-2026-08-05)
- 2026-08-02 — [A location is a PLACE, and a market is an option on one (2026-08-02)](DECISIONS-through-v11.14.5.md#a-location-is-a-place-and-a-market-is-an-option-on-one-2026-08-02) — superseded in part 2026-11-13 (the fold of legacy locations on load: `docs/DECISIONS.md` §29)
- 2026-07-19 — [The location sub-type has one owner, and it is this feature (2026-07-19)](DECISIONS-through-v11.14.5.md#the-location-sub-type-has-one-owner-and-it-is-this-feature-2026-07-19)
- 2026-08-02 — [`returnGoodsTo` was throwing, and the default delete policy was losing goods (2026-08-02)](DECISIONS-through-v11.14.5.md#returngoodsto-was-throwing-and-the-default-delete-policy-was-losing-goods-2026-08-02)
- 2026-08-01 — [The banked-coin column is retired, and the sweep is the migration (2026-08-01)](DECISIONS-through-v11.14.5.md#the-banked-coin-column-is-retired-and-the-sweep-is-the-migration-2026-08-01)
- 2026-08-01 — [Deleting a place returns goods by default, and that is a setting, not a rule (2026-08-01)](DECISIONS-through-v11.14.5.md#deleting-a-place-returns-goods-by-default-and-that-is-a-setting-not-a-rule-2026-08-01)
- 2026-07-22 — [Imported tables become Foundry documents (2026-07-22)](DECISIONS-through-v11.14.5.md#imported-tables-become-foundry-documents-2026-07-22) — superseded in part 2026-12-10 by "2026-12-10 — Tables with a codec live in the RollTables tab again" (a table that has a codec is its own RollTable, not a projection of the store); superseded in part 2026-12-10 by "2026-12-10 — Encounter, rarity and people tables are RollTables" (docs/lib/DECISIONS.md) (the encounter, rarity and people projections, the column drop and the keyed-field read-back leave `table-docs.mjs`); superseded in part 2026-12-10 by "2026-12-10 — The Ruledata Browser projects no RollTable" (the RollTable half of the export)
- 2026-07-22 — [The sheet is tabs, not one long page (2026-07-22)](DECISIONS-through-v11.14.5.md#the-sheet-is-tabs-not-one-long-page-2026-07-22)
- 2026-07-19 — [A write to the table store is verified, not assumed (2026-07-19)](DECISIONS-through-v11.14.5.md#a-write-to-the-table-store-is-verified-not-assumed-2026-07-19) — superseded in part 2026-12-10 by "2026-12-10 — Tables with a codec live in the RollTables tab again" (the store holds only the tables that have no codec; a table document's write is verified by the documents Foundry returns)
- 2026-07-19 — [Founded as the extraction program's binding target (2026-07-19)](DECISIONS-through-v11.14.5.md#founded-as-the-extraction-programs-binding-target-2026-07-19)
- 2026-08-11 — [Storage can be turned off again (2026-08-11)](DECISIONS-through-v11.14.5.md#storage-can-be-turned-off-again-2026-08-11)
- 2026-08-11 — [Stored goods are always somebody's; there is no unowned pile (2026-08-11)](DECISIONS-through-v11.14.5.md#stored-goods-are-always-somebodys-there-is-no-unowned-pile-2026-08-11)
- 2026-08-13 — [The market subtree gains a `goods` fragment owned by markets](DECISIONS-through-v11.14.5.md#2026-08-13--the-market-subtree-gains-a-goods-fragment-owned-by-markets)
- 2026-08-20 — [Materialized tables get names, folders, and a way out](DECISIONS-through-v11.14.5.md#2026-08-20--materialized-tables-get-names-folders-and-a-way-out) — superseded in part by "2026-09-10 — Materialized tables live on the library's shelves"; "2026-11-13 — Only what the module and the current system write is served"; "2026-12-10 — Tables with a codec live in the RollTables tab again" (folders and names for a table that has a codec); `docs/importer/DECISIONS.md`, "2026-12-10 — A folder the importer makes carries the source stamp, and Remove ALL imports removes a codec table's data" (removing a table that has a codec removes its data); "2026-12-10 — Encounter, rarity and people tables are RollTables" (docs/lib/DECISIONS.md) (a table's name is its id made readable and a sub-table's is `<table> — <sub>`); "2026-12-10 — The Ruledata Browser projects no RollTable" (no RollTable is named, filed or exported)
- 2026-08-20 — [Materializing tables batches its writes, and stops saying `text`](DECISIONS-through-v11.14.5.md#2026-08-20--materializing-tables-batches-its-writes-and-stops-saying-text) — superseded in part 2026-12-10 by "2026-12-10 — The Ruledata Browser projects no RollTable" (a table is never projected as a RollTable; the Browser exports, and takes a drop of, a JSON page only)
- 2026-08-20 — [Stored table text is HTML-normalized, and comparing it raw was wrong](DECISIONS-through-v11.14.5.md#2026-08-20--stored-table-text-is-html-normalized-and-comparing-it-raw-was-wrong)
- 2026-08-20 — [Result sets compare as a multiset, because storage reorders them](DECISIONS-through-v11.14.5.md#2026-08-20--result-sets-compare-as-a-multiset-because-storage-reorders-them) — superseded in part 2026-12-10 by "2026-12-10 — The Ruledata Browser projects no RollTable" (a table is never projected as a RollTable; the Browser exports, and takes a drop of, a JSON page only)
- 2026-09-10 — [Materialized tables live on the library's shelves](DECISIONS-through-v11.14.5.md#2026-09-10--materialized-tables-live-on-the-librarys-shelves) — superseded in part by "2026-11-13 — Only what the module and the current system write is served"; "2026-12-10 — Tables with a codec live in the RollTables tab again" (a table that has a codec is not on a shelf); "2026-12-10 — The Ruledata Browser projects no RollTable" (no RollTable is on a shelf; what an earlier pass put there is deleted)
- 2026-09-12 — [Deposit reach asks one question of one subject](DECISIONS-through-v11.14.5.md#2026-09-12--deposit-reach-asks-one-question-of-one-subject)
- 2026-09-15 — [Reach asks about the character, and about one body at a time](DECISIONS-through-v11.14.5.md#2026-09-15--reach-asks-about-the-character-and-about-one-body-at-a-time) — superseded in part by "2026-10-01 — The Judge's own payment is carried past the reach gate"; "2026-11-13 — A Judge named as an owner is not one"
- 2026-09-16 — [A point of interest is a place's token, not a note](DECISIONS-through-v11.14.5.md#2026-09-16--a-point-of-interest-is-a-places-token-not-a-note) — qualified 2026-11-18 by "A pack set down is a pile on the ground, at risk and not lost" (a ground pile's token is not one)
- 2026-09-16 — [A district's place names its region](DECISIONS-through-v11.14.5.md#2026-09-16--a-districts-place-names-its-region)
- 2026-09-30 — [A place has a role](DECISIONS-through-v11.14.5.md#2026-09-30--a-place-has-a-role) — superseded in part by "2026-11-14 — A city gate is the point of entry to the market it stands inside"
- 2026-10-01 — [Banked is not a state coin can be in](DECISIONS-through-v11.14.5.md#2026-10-01--banked-is-not-a-state-coin-can-be-in)
- 2026-10-24 — [A place another place sits in is not empty](DECISIONS-through-v11.14.5.md#2026-10-24--a-place-another-place-sits-in-is-not-empty)
- 2026-11-05 — [Storage is switched on by intent](DECISIONS-through-v11.14.5.md#2026-11-05--storage-is-switched-on-by-intent) — superseded in part by "2026-11-14 — 32. Four one-time conversions go, one slice per feature" (docs/DECISIONS.md); superseded in part 2026-11-25 by "A place's owner administers it" (the GM-only switch: Hold goods and an item dropped on the sheet are the place's owner's)
- 2026-11-05 — [A place's notes have a tab of their own, and notes keep a place](DECISIONS-through-v11.14.5.md#2026-11-05--a-places-notes-have-a-tab-of-their-own-and-notes-keep-a-place)
- 2026-11-11 — [A spoil is released by the Judge, not claimed by a throw](DECISIONS-through-v11.14.5.md#2026-11-11--a-spoil-is-released-by-the-judge-not-claimed-by-a-throw) — superseded in part 2026-11-25 by "A place's owner administers it" (the retrievable lock is the place's owner's)

## 2026-11-13 — A Judge named as an owner is not one

**Asked** (owner, 2026-11-13): "should a GM listed as an owner stop counting
toward deposit/coin reach in this release?" **Answer, verbatim:** "Fix now
(Recommended)". This reverses 2026-10-10, which ruled that it stays and that
leaving Judges out of `ownersShare` is roadmap work. For example: a Judge
creates a character and a warehouse; both carry that Judge at OWNER by
Foundry's own stamp; the character, standing nowhere near it, no longer reaches
the warehouse until it is pinned, stood at, or a player is given OWNER on it.

**Ruled.** `ownersShare` skips an owner whose user is a Judge (core's `isGM`,
which includes the assistant role), read from the user the ownership map names
and never from the seat. An id that names no user counts for nobody. A Judge
stands for no character, so sharing one says nothing about whose a place is.

**Evidence (what 2026-10-10 did not weigh).** The answer depended on who pressed
Create: the same character and place were in reach or not by which seat made
them, with no pin, token, link or vault in play. The stamp also widened through
`companionOwns`: a player's character marching beside a Judge-made NPC reached
every place that Judge made.

**Rejected:** a `game.user.isGM` bypass (the seat then decides, 2026-09-15's
defect again). **Rejected:** counting `GAMEMASTER` only, which keeps the stamp
alive for an assistant who creates. **Rejected:** stripping the stamp at create,
which reaches no document made before the release and fights core's own rule.
**Rejected:** a setting (a toggle on a gate whose right answer is not in
dispute). **Rejected:** auto-pinning what a Judge makes (writes player-facing
state nobody asked for).

*Cost:* a Judge-made character stops reaching an unlinked, non-pinned place a
Judge also made, and a Judge-only NPC stops reaching any unlinked place on
ownership alone, so deposits and coin acts that passed on the stamp now answer
`notYours` or `outOfReach` in a running campaign. The way back is a Judge's act:
pin the place to the character, stand at it, or give the player OWNER on it.
Retrieval stays ungated, and a Judge's own coin acts still pass.

## 2026-11-13 — A dropped actor means what the tab it lands on says

**Ruled.** On the recruitment tab a dropped NPC is somebody the party can hire; anywhere else it is somebody who is simply here (an occupant: the innkeeper, the garrison, the stabled mule). Both readings are right in their own tab and wrong in the other, so the drop target arbitrates. A location dropped on a location is nesting whichever tab it lands on, through the cycle guard.
**Rejected.** A modifier key to choose the reading: nobody would find it.

## 2026-11-13 — The stash picker moves everything in one transfer call

**Ruled.** Everything picked in the stash dialog moves in one transfer call, because a single move that fails halfway is far easier to reason about than twenty that each might. A container is flagged in the picker so nobody is surprised that its contents travel with it.

## 2026-11-13 — The storage manager writes direct and is last-write-wins — SUPERSEDED IN PART 2026-11-25, 2026-12-09

**Ruled.** The manager is a GM tool, so its writes go direct with no sockets. Two GMs driving it at once is last-write-wins on distinct items, which is documented rather than defended against.
**Rejected.** The socket-and-claim-token machinery: it exists for player-triggered flows, not for two people sharing one admin screen.

## 2026-11-13 — A market's till float is stored, and a null one derives once

**Ruled.** `system.market.tillTargetGp`, the till float a market keeps in coin, is stored and never a buried derivation, because it is a knob other systems turn. Null means derive once and write it back: families × income from the imported tables, a placeholder setting otherwise. The month sweep tops the house coin up to it, and `tillRefreshTime` is that sweep's watermark.

## 2026-11-13 — The Judge's record of a place is a second field, not a gate on the shared notes

**Ruled.** `system.gmNotes` is a second field beside `system.notes`, so the two are visibly different records instead of one field whose audience depends on a setting; the notes are shared. It renders only inside the sheet's GM region, which is the whole of its protection: the same UI convention the roster's `hidden` follows, not a security boundary.
**Rejected.** A gate on `notes` that varies its audience by a setting.

## 2026-11-14 — A city gate is the point of entry to the market it stands inside

Asked "Every place offers a Role of "City gate" on its Contents tab, and
settlement imports set it, but nothing in the module reads it. Keep the
control or drop it?", the owner answered: "Fix the gates to follow RAW rules
for entry to a town/city."

**Ruled.** The rules print one entry procedure, the market's (RR ch. 8,
Entering the Market, RR 370–372), and its step 3 is charged at the point of
entry, which the page says a city gate is. The markets feature already
charges that step, so the role is made to lead to it rather than to charge
anything of its own. A place with the `gate` role is the point of entry to its
nearest ancestor with a market. Its sheet links that market and opens the
market's Ventures tab. Standing at it counts as standing at the market, inside
the one definition of reach, so the entry the gate offers is never refused at
the gate, and the next day's trading from the same spot is not either. This
supersedes in part "A place has a role" (2026-09-30): its "settlement board's
gate action" is not built and is not the role's reader.

**Rejected:**

- Gate hours, shutting at night, the watch's word, a refusal at the gate: no
  page prints them, and no house rules ship.
- Entry allowed only through a gate. The page names gates among other points
  of entry, and a market nobody drew a gate for must stay enterable.
- A reach clause for market entry alone. That would be a second definition of
  reach, refusing the next day's trade at the spot where entry was allowed.
- A port or caravanserai role beside the gate. The mechanic is the same, and a
  Judge marks one as a gate.
- Recording which gate a party used. Nothing printed varies by gate.

*Cost:* every gated market has a second body for deposits and coin as well as
entry, since reach is one rule. A world's gates are walked once per reach
sweep, or once per call where a caller holds no scan.

## 2026-11-14 — A market's class is the Judge's or the table's, and otherwise unknown

A place with a market and no `marketClassOverride` and no urban families read as
a class the module chose, and so did a family count below the settlement table's
smallest bracket. Both defaults are gone:
`system.marketClass` is the override, else the imported table's class for the
families, else `null` (the owner's "Missing imports stay blank with page
reference as a subtle clue", and "a figure a page prints is imported"). The
class badge on the sheet is then blank with the page reference (RR 352) as its
tooltip, and no search fee shows.

- **The session's call, owner may overrule: the 1 to 6 range stays.** The
  clamp and the override field's bounds are the count of the grid's class
  columns, structure and not a printed rung.
- **The session's call, owner may overrule: a count below the smallest bracket
  is unknown.** The page prints one more settlement row below the recipe's
  first, a class with a footnote that confines it to a domain's stronghold, so
  its answer is conditional and no single class names it. `table-recipes.mjs`
  does not read that row; reading it would be a recipe change, and a row the
  getter could then return only where the place is a stronghold. Until then
  that count answers null.
- **The session's call, owner may overrule: `hasMarket`, not the class, says
  whether a place is a market for coin.** `exchangeTermsAt` and the till read
  `marketClass != null` as "has a market" only because the class had never
  been null for one; neither uses the class, so both read the subtree's
  presence.

Rejected: a blank class option on the override select that stands for a
default; a "class not set" notice (the owner's ruling is a blank field and a
page reference, no text saying it is missing). *Cost:* a market a Judge adds
and does not describe does nothing in henchmen and trade until a class is set;
a world that relied on the fourth class sets it once.

## 2026-11-16 — A place's parent is its filing, not where its token stands

The native-regions audit inferred that a place's quarter, copied into
`system.parentUuid` when the place is made, goes stale once its token moves.
Checked against the code, the copy is not a position: every reader of
`parentUuid` walks the hierarchy (the sheet's breadcrumb and contents,
`gateMarketOf`, `domainOf`, `factionsAt`, `cityStampOf`, the prune's
`emptyOfPlaces`), and every reader that needs position already asks geometry
(`travelToPlace`, `districtPlace`, `districtUnder`). It stands on "Places
nest" (2026-08-02) and on the stored record winning over a live observation
(`docs/lib/PLACES.md`). The owner's rulings the audit served: "The new actor
types like districts are a UI for the more complex needs, not a replacement
for a fundamental object type", and "Design principles, composition (extend)
better than bespoke": the Region answers where a token stands, and the
place's parent answers where it is filed.

Rejected: repointing the readers at the token's Region, since none of them
means the token's ground; and re-filing a place when its token moves, which
overwrites the Judge's filing and has no single answer for a place with
tokens on several maps. *Cost:* a Judge who drags a promoted place into
another quarter sees the breadcrumb keep the old one until they re-file it by
a drop on the sheet.

## 2026-11-18 — A pack set down is a pile on the ground, and at risk — SUPERSEDED IN PART 2026-11-19

**Ruled** (owner, 2026-11-18, intake row T-0653), on load, verbatim: "no, but it
is on the ground and at risk". On the approved design: "Take recommendations",
then "Build it now". For example: a character
wearing a Backpack with torches, 40 gp and a dagger inside sets it down. The
pack and everything in it leave them for a pile at their token and their Load
drops; the pile is listed with their goods kept elsewhere as at risk; picking it
up puts the pack back on their Back with whatever is still in the pile.

**Superseded in part 2026-11-19:** who may take from the pile. The design left
it open and its recommendations assumed only the character's own rows; see
"Anyone standing at a pile may take from it" below.

**Settled by "Take recommendations"** (the design's recommended option on each
point):

- The container and everything inside it move whole to a ground pile at the
  character's spot, through lib storage's `stash` (1B).
- At risk means only that the pile is reachable and stays where it is. The module
  runs no loss or theft check (2A).
- Any carried container may be set down, a sack included (3A; RR ch. 4,
  Sack, Large).
- Per character only (4A).
- Pick up restores the worn slot, with whatever is still in the pile (5A).
- Pick up is not reach-gated, as every retrieval (6A; 2026-08-06).
- The pile is a location carrying `flags["acks-extras"].ground`, owned by this
  feature, which is the sub-type's one owner (2026-07-19). It is made on the
  Judge's seat and authorized on the user who asked. See MODEL, "On the ground".

**Qualifies 2026-09-16, "A point of interest is a place's token, not a note".**
That ruling makes every location's token a point of interest. A pile is a
location with a token, and filing it as one would put a deployed wagon under it
and offer it as somewhere to walk to. `standsAsPlace` leaves a pile out and
nothing else about the 2026-09-16 ruling changes.

**Rejected:** a pile owned by the player, or left at the location default of
OWNER (it would take deposits from anywhere and from companions, since
`ownersShare` counts a place's default level). **Rejected:** creating the pile
on a Player's seat (a Player may not create an actor or a token, or delete an
actor). **Rejected:** removing an empty pile by prune (prune keeps a provider on
purpose, so removal must be a hook). **Rejected:** relying on `keepId` to keep
the container's id (both legs of a transfer mint new ids), so the record carries
the old one. The unchosen options of the six questions were not kept with the
design, so none are listed here.

*Cost:* the pile's contents are kept at a place, so a payment under the
`all` coin scope can draw on coin set down in a pack, and a Judge who deletes a
pile still holding goods gets them back inside a wrapper container with no slot
to return to. Landing on another character's sheet never restores a slot.

## 2026-11-19 — Anyone standing at a pile may take from it

**Ruled** (owner, 2026-11-19, intake row T-0653), asked "can another player's
character take straight from someone else's pile?", verbatim: "Yes, anyone
there". Earlier rulings stand: "no, but it is on the ground and at risk";
"Take recommendations"; "Build it now". The approved design said anyone at the
pile can take from it. For example: Bran sets down his Backpack. Alys's player,
whose character stands at the pile, takes Bran's rope from it with no Judge
involved.

**Supersedes in part 2026-11-18**, on who may take. *New evidence:* the owner's
answer to the question that entry's design left open; before it the only rule
written was lib storage's, which lets a seat take rows stamped to its own
character.

- A character that reaches a pile (`depositReach`, its own token) takes any
  row on it, through lib storage's relayed retrieve; the Judge is not asked.
- A character away from it takes only rows stamped to them, so Pick up stays
  reachable from anywhere (2026-11-18, 6A) and a stranger cannot take at a
  distance.
- Every other provider keeps the rule it had.
- A pack taken by a bystander lands on them loose: its record is cleared and
  the worn mark that rode the transfer is taken off. The pile goes once it
  holds nothing.

**Rejected:** a pile owned by its owner or by the players, so that ownership
carries the right to take (it would also take deposits from anywhere, as
2026-11-18 rejected); a Judge's approval per take.

*Cost:* a character can lose a pack's contents to anyone who walks up, which
is the at-risk the owner ruled for; the module runs no theft check. The pile's
own sheet does not yet show a bystander take controls; that surface waits on
the owner's design approval, and until then the take is the relayed API call.

## 2026-11-19 — The sheet takes from a pile, to the approved board

The owner, on the third board (taking from a pile): "Approve, build it". The
Equipment tab's Kept elsewhere now lists a pile a character stands at and
offers Take on every line, which is the surface the 2026-11-19 entry above
(anyone standing at a pile may take from it) waited on, and so ends the cost line
there that the sheet showed no take controls. The surface is the character
sheet's, and its rulings are in that feature's DECISIONS and MODEL; the take
itself is still the relayed retrieve.

## 2026-11-25 — The table default for a new place stops at the importer's stamp (T-0813)

**Ruled.** A new location whose creation data names no ownership default is opened to the
table at Owner (`preCreateActor`). One route brought an imported place to that default with
its imported text on it: the importer's write to the Actors tab where a line's compendium
cannot open (`createDoc`, which announces it), since the importer's data names no ownership.
`placeOpensToTable` (lib `place.mjs`) now answers the hook: creation data that names a
default, or that carries the importer's stamp (`cookbookId`), is left at core's own default,
None, which is the level every world copy the importer makes itself already carries. A place
made by hand carries no stamp and is opened to the table as before. A place dragged out of a
compendium was never on this route: core 14's import names the default None itself
(`WorldCollection#fromCompendium`), and the hook yields to a named default.
[A place's notes answer to ownership](DECISIONS-through-v11.14.5.md#a-places-notes-answer-to-ownership-not-to-the-judges-seat-2026-08-05)
stands; this decides only which places start owned. The shape was settled between the
sessions working the 2026-11-25 batch of reports and has not been put to the owner.

**Rejected.** Dropping the table default for every place: a place a Judge makes at the table
is the party's shared record, and the default is what makes an inn or a vault's hall usable
without an ownership dialog each. Reading the compendium source (`_stats.compendiumSource`)
in place of the stamp: the importer's write to the Actors tab carries no source. Naming the
ownership in each of the importer's place builders: the next builder written would take
the table default again.

**Cost.** An imported place the importer wrote to the Actors tab is closed to players until
the Judge opens it (Actors tab, right-click the place, Configure Ownership), and one written
there before this change is still the table's. An imported place is now stored in its
compendium with a default of None where it was stored with Owner; core reads a compendium
document's level from the compendium, so nothing reads the difference.

## 2026-11-25 — One hook writes a new place's table default

**Ruled.** The location feature's `preCreateActor` hook is the only writer of a new
location's ownership default. The henchmen feature's hook of the same kind is removed. It
opened every new location that named no default, the importer's stamp or not, and it ran
beside this one, so a stamped place the entry above leaves at None was opened at Owner all
the same.

**New evidence.** The walk `formation-hidden-place`, run against the entry above as
landed, read an ownership default of Owner on a place made with the importer's stamp and no
named ownership. The copy dragged out of a compendium read None in the same run, since
core's import names that default and both hooks yield to a named one.

**Qualifies** henchmen's
[Recruiting needs no GM client online](../henchmen/DECISIONS-through-v11.14.5.md#recruiting-needs-no-gm-client-online-2026-07-22):
a place made by hand is still opened to the table, by this feature's hook, and the routing
that ruling describes is unchanged. Which feature writes the default follows henchmen's
[The location sub-type belongs to the location feature](../henchmen/DECISIONS-through-v11.14.5.md#the-location-sub-type-belongs-to-the-location-feature-2026-07-19).

**Cost.** None beyond the entry above: the place its Cost line describes is now the place
the module makes.

## 2026-11-25 — A link needs every end it writes — SUPERSEDED IN PART 2026-11-29

**Authority** (owner, 2026-11-25, verbatim): "Tool permissions are hardcoded (e.g. summons)
by server role instead of object ownership, only judge secrets are supposed to be an
exception to this rule". With it, on who owns what (T-0793): "Spell owner can setup the spell
as needed. Trusted players own their sheet and instances of items within. I guess regular
Player only gets ownership of the sheet itself and not subitems they don't own? In either
case the approach is follow foundry permissions, don't invent new ones." The owner's standing
line on automation stays: "players get blocks, judges get warnings".

**Ruled.** Linking or unlinking a scene or a Region to a place (`linkScene`, `unlinkScene`,
`linkRegion`, `unlinkRegion`, `scene-link.mjs`) answers to ownership of every document the
call writes, and not to the seat's role. A link writes the scene's (or Region's) flag, the
place's mirror, the mirror of the place the scene named before, and the scene the place held
before; the call refuses unless the seat owns each of those that it would write. A scene
that is a part of its place writes its flag alone and needs the scene alone. A refusal is a
warning (`ACKS-LOCATION.place.linkNotOwner`), changes nothing, and the function answers
`false`; a caller that must know whether a link landed reads that answer. Foundry answers
OWNER on every document for a Judge, so a Judge passes with no role read. The same test
draws the sheet's Unlink control (`canUnlinkScene`: the place is editable and the scene it
names is owned) and the Scene configuration's Place row (drawn for the scene's owner, listing
the places the seat owns and the one already linked). The row's new-place button stays the
Judge's, since making a place is a world Actor create that this entry does not change.

**Rejected.** A relay through the Judge's client for the previous place's mirror, which
would let a Player re-link a scene away from a place they do not own: the write would reach
a document the seat has no ownership of by way of a Judge's client, where the owner's rule is
to follow Foundry's ownership. Writing only the ends the seat owns and leaving the mirror to
the repair hooks: the hooks act only on a Judge's own write, so a Player's half-link would
stay untrue until a Judge touched it. A role test beside the ownership test: nothing in the link
is a Judge's secret.

**Cost.** A scene linked to a place the Player does not own cannot be moved by that Player
to another place; a Judge moves it, or the owner of the old place unlinks it first. The
mirror hooks (`updateScene`, `updateRegion`, `deleteScene`, `deleteRegion`) are unchanged and
stay a Judge's repair: a Player's flag write made outside these functions is not repaired,
as before.

**Stands.** [A location is a PLACE, and a market is an option on one](DECISIONS-through-v11.14.5.md#a-location-is-a-place-and-a-market-is-an-option-on-one-2026-08-02):
the scene's flag is canonical and the place carries the mirror.

## 2026-11-25 — The Storage tab shows to a seat that observes the place

**Authority** (owner, 2026-11-25, verbatim): "Tool permissions are hardcoded (e.g. summons)
by server role instead of object ownership, only judge secrets are supposed to be an
exception to this rule". With it (T-0793): "In either case the approach is follow foundry
permissions, don't invent new ones." The release hub ruled on the places batch: Storage
shows at OBSERVER, and every write needs OWNER.

**Ruled.** A place's sheet shows its Storage tab to a seat that has OBSERVER on the place
(`canSeeStorage`, Foundry's `testUserPermission`), where the tab was drawn for a Judge's seat
alone. For example: Bran, a Player, observes a market town that Alys's character stores goods
at; his sheet of the town now has a Storage tab listing Alys's rows and the house's till
total. A seat at LIMITED or below has no tab. The Things, Settings and GM View tabs stay the
Judge's in this change. On the tab:

- the deposit and take controls are live on a sheet the seat cannot edit
  (`VIEWER_CONTROLS`), since each moves goods through the storage relay, which checks the
  acting character's owner; a take is offered on the rows stamped to a character the seat owns
  and on a house row marked retrievable, as before;
- **Hold goods here**, the house lock and **Open manager** stay the Judge's controls: the tab's
  audience grew and theirs did not;
- a ground pile takes no deposit from anyone, a Judge included, as the character sheet's and the
  system sheet's Storage tabs already hold (`canDeposit`);
- a pile's own sheet is the same tab, so a pile's *Open* follows the same test (character
  sheet's DECISIONS, "Open on a pile's row needs OBSERVER on the pile").

**What the widening shows.** To a seat that observes the place: whose goods are held there,
each owner's rows, and the house's coin as a till total. No ruling makes any of that secret:
a place's Storage lists what characters stored, a Judge's hidden material lives in the
fields this change leaves alone (the notes, the slander, the hidden occupant flag), and
Foundry gates no read, so every pack and world document already reaches every seat's client.
A Judge who wants a place's goods out of a seat's sight takes the seat's observer level away
in Configure Ownership, the same control that decides the sheet.

**Supersedes in part** henchmen's archived
[Recruiting needs no GM client online](../henchmen/DECISIONS-through-v11.14.5.md#recruiting-needs-no-gm-client-online-2026-07-22),
its clause that the sheet still hides GM-only tabs from players, for the Storage tab. Settings,
Things and GM View keep it until the change that follows.

**Rejected.** A new module setting or flag that shows or hides the tab: the owner's rule is to
read Foundry's own level.

**Cost.** A hand-made place opens to the table at OWNER (the two table-default entries of this
date), so every Player's seat of one now has the tab, along with the places a Judge has set to
OBSERVER and every ground pile, which is Observer to every seat. A Judge's seat of a pile loses
the deposit control it had on one.

## 2026-11-25 — A place's owner administers it — SUPERSEDED IN PART 2026-11-26

**Authority** (owner, 2026-11-25, verbatim): "Tool permissions are hardcoded (e.g. summons)
by server role instead of object ownership, only judge secrets are supposed to be an
exception to this rule". With it (T-0793): "Spell owner can setup the spell as needed.
Trusted players own their sheet and instances of items within. I guess regular Player only
gets ownership of the sheet itself and not subitems they don't own? In either case the
approach is follow foundry permissions, don't invent new ones." The owner's standing line on
automation stays: "players get blocks, judges get warnings". The release hub ruled on the
places batch: a hand-made place keeps OWNER as its default, so ownership is Foundry's and the
Judge's manual override is Configure Ownership; Remove market is allowed to a Player owner,
the market going whole, the slander included; and a special-hire drop needs OWNER of the
place and of the dropped actor.

**Ruled.** What a place's owner writes on it answers to `isOwner` on the place (the sheet's
`isEditable`), and not to the seat's role. For example: Bran, a Player, owns a market town a
Judge made at the table. He adds the market to a second place, picks its role, edits a
garrison's note, takes the coin the house holds, locks and unlocks a row, switches storage on
at a third place and nests a fourth under it, all from the place's sheet from the Actors
sidebar tab. The Judge's seat passes every test, as Foundry answers OWNER on every document
for a Judge.

- **Settings** is a tab for a seat that can edit the place (`tabs.gmSettings`; its label is
  "Settings"). Split is drawn for a seat that can create an actor (`canSplit`), and `splitPlace`
  asks the same and lowers the count only once the new member exists; the demographics export
  is drawn for a seat that can create a table (`canExportTable`). Unlink scene keeps slice 3's
  `canUnlinkScene`.
- **Market administration**: Add market, Remove market, the role select, the candidate,
  special-hire and occupant-note controls and the demographics drop answer to the place's
  owner. A hire is offered only by dropping an actor the seat owns onto a place it owns, since
  a hire rewrites the actor's ownership toward the employer (`hireExistingActor`).
- **Nesting**: a place dropped on a place nests when the seat owns both, and Detach is drawn
  on a row whose child the seat owns (`canDetach`); the no-market hint on a gate is for the
  place's owner.
- **The house bucket**: the owner takes freely and holds the retrievable lock (`houseControls`,
  `#onHouseRetrievable`); a seat that does not own the place takes a house row only once it
  is marked retrievable. The lock's label is "Retrievable" and a spoil row says it is released
  by the place's owner.
- **Hold goods** and an item dropped from a compendium or the sidebar onto the sheet (filed
  under the house) are the owner's.

**Stays the Judge's.** The Judge's secrets are hidden as before: the slander section is
drawn whole or not at all, so an owner's form carries no slander path and the stored rows are
left as they are; the hidden-occupant toggle; the Things and GM View tabs; the details mask on
a posting; and a lied level. Open manager stays the Judge's until its own slice.

**Known and accepted: the default makes this every player's.** A hand-made place opens to the
table at OWNER (the two table-default entries of this date), so on one, every player can take
the till (which the month sweep tops back up to `tillTargetGp`, so the draw refills), add or
remove a market, nest places and hold goods. The hub ruled this on 2026-11-25 and flagged it
to the owner. The strongest counter is that the 2026-07-22
direction ("new location actors default to OWNER ownership so players can post searches, run
due processing and hire without a GM logged in") named the hidden tabs as its guard, and
reading it as consent to every player emptying a till overreads it. The Judge's manual
override is Configure Ownership on the place, which lowers a seat to OBSERVER and takes all
of the above away at once; an importer-stamped place already starts below OWNER.

**Remove market.** A Player owner's Remove market removes the market whole, slander
included. The slander is part of the market's record, and it goes with it; the confirm on a
seat that is not a Judge's tallies postings, candidates and special hires, and carries no
slander line, which the Judge's confirm keeps. A Judge who wants to keep a market takes the
place's ownership back from the seat in Configure Ownership.

**Supersedes in part** the archived
[Storage is switched on by intent](DECISIONS-through-v11.14.5.md#2026-11-05--storage-is-switched-on-by-intent):
its sentence that a place holds goods once a GM turns that on (Hold goods here, a GM's drop of
an item on its sheet) becomes the place's owner. The intent rule stands: the create hook still
sets no flag. And the archived
[A spoil is released by the Judge, not claimed by a throw](DECISIONS-through-v11.14.5.md#2026-11-11--a-spoil-is-released-by-the-judge-not-claimed-by-a-throw):
the retrievable lock is the place's owner's, a Judge on a Judge's place. A spoil still has no
claim control. Neither was under 7 days.

**Rejected.** A role test beside the ownership test, which invents a permission Foundry does
not have. A refusal of Remove market while slander is held: its only purpose would be to
protect a Judge's record on a document the Player owns, and Foundry gates no read, so only
the display ever hid the rows. A new module setting or flag for who administers a place.

**Cost.** Settings reaches a seat that never had it, so the market's configuration (urban
families, rarity overrides, blocked classes) is open to every owner of a place. Where a Judge
needs a place left alone, Configure Ownership is the whole of the override.

## 2026-11-25 — The storage manager opens on any seat and works on what it owns — SUPERSEDED IN PART 2026-12-09

**Authority** (owner, 2026-11-25, verbatim): "Tool permissions are hardcoded (e.g. summons)
by server role instead of object ownership, only judge secrets are supposed to be an
exception to this rule". With it (T-0793): "Spell owner can setup the spell as needed.
Trusted players own their sheet and instances of items within. I guess regular Player only
gets ownership of the sheet itself and not subitems they don't own? In either case the
approach is follow foundry permissions, don't invent new ones." The standing line on
automation stays: "players get blocks, judges get warnings". The release hub ruled that a
hand-made place keeps OWNER as its default.

**Ruled.** The storage manager opens on every seat, from the place sheet's Open manager, the
settings menu, the macro and the exported function, and it works on the places the seat
owns (`isOwner`), not on the seat's role. For example: Bran, a Player, owns a market town and
his own vault. He opens the manager from the town's Storage tab, sees the two, and moves the
hoard he stored at the town into his vault. A place he only observes, or has no level on,
is not in the list, and nobody can tell from the window that it exists.

- **Places**: the rail, the move targets and the current place are the providers the seat
  owns. A place handed to the window that the seat does not own is dropped for the first
  owned provider, or for none, so its goods are never drawn.
- **Characters**: Reassign offers the characters the seat sees at LIMITED or better
  (`testUserPermission`), the test the sheet's market gate already uses.
- **Add a place** lists the actors the seat owns.
- **Creating an actor** follows Foundry's own right (`Actor.canUserCreate`, the context's
  `canCreate`): Create vault and the new-place move target are drawn and run only with it. A
  seat that never had the right gains nothing, and none loses one. A relay that creates
  actors for a seat without the right was rejected, since it would be a permission Foundry
  does not grant.
- **The settings menu** is `restricted: false`. Foundry's `restricted` keys a menu to the
  SETTINGS_MODIFY permission, and this menu opens a document tool, not a setting.
- **The macros**: Open Storage Manager has no role line; Enable Storage Here and Disable
  Storage Here warn "You do not own \<name>." on an actor the seat does not own.
- **Writes** stay direct, so two seats at once are last-write-wins on distinct items, as
  before. Each write is already owner-checked below the window: the place update,
  `setProvider` and `retrieve`, and `transfer` refuses a character the seat does not own.

**Supersedes in part** [The storage manager writes direct and is last-write-wins](#2026-11-13--the-storage-manager-writes-direct-and-is-last-write-wins--superseded-in-part-2026-11-25-2026-12-09):
its clause "The manager is a GM tool". The direct writes and last-write-wins stand. The entry
was 12 days old. It also closes the "Open manager stays the Judge's" sentence of
[A place's owner administers it](#2026-11-25--a-places-owner-administers-it--superseded-in-part-2026-11-26).

**Rejected.** A role test beside the ownership test, which invents a permission Foundry does
not have. A vault-and-place create relay (above).

**Cost.** Every player who owns a hand-made place can move its goods, reassign whose they
are and turn its storage off, all of which only a Judge could. Under the default of OWNER on
a hand-made place that is every player, and Configure Ownership on the place is the Judge's
override.

## 2026-11-26 — The table default is written without touching what the next actor starts with (T-0876)

**Found.** The live walk of the entry above failed on every run: a place made carrying the
importer's stamp came out at Owner where it was made straight after a hand-made one, and at
None where it was made alone. `placeOpensToTable` answered correctly both times. The level
came from core. Where creation data names no ownership, core 14 gives the pending document
the ownership field's own initial object as its source, one object for every Actor, and
`updateSource` merges into it in place. The hook's write of Owner on one hand-made place
therefore became the level every later Actor started with on that client until its page was
reloaded: a place, a monster made from the sidebar, an importer's write that names no level.
Reproduced against the install's own `common/` code (core 14.370), where a merge, a dotted
key and a forced replacement all change the field's initial.

**Ruled.** A preCreate never writes ownership through `updateSource` alone. Lib's
`setPendingOwnership` (`util.mjs`) gives the pending source an ownership object of its own
and then merges the levels in; the location hook is its one caller. The same probe shows the
next pending document then starts at None and the field's initial is unchanged.

**Rejected.** Writing the level into the hook's `data` argument: core sends the pending
document, not that object. Waiting on a core fix: the leak opens actors to players.

*Cost.* An actor a world already holds at Owner by this route stays so (owner, 2026-11-11: no
repair tools for previous-version data); Configure Ownership on the actor is the Judge's
correction. The helper assigns to `_source`, which core does not document as a write path.

## 2026-11-26 — Paying a place is a transfer of exact coins, and nothing else

A report asked for a way to move money to the house through a place sheet instead of only by buying things. The owner: "this is just a transfer tool, in". Standing rulings it was built under: "every value has a control, everything has a manual override or entry point, and nothing is buried in a hidden table"; "follow foundry permissions, don't invent new ones"; "players get blocks, judges get warnings"; "No shipping house rules please".

**Ruled.** **Pay the house** on the Storage tab moves the coins a payer picks, row by row and count by count, into the place's own coin (`lib/money.mjs` `giveCoin`). No price, no sale, no market roll and no change, so thirty gold pieces paid are thirty gold pieces at the place. It reuses the purchase's reach (`coinReach`), its Judge override notice and the module's relay, and it adds no permission: a seat writes the place if it owns it and otherwise relays, and the relay checks the sender owns the payer. A Player out of reach is blocked with the reason; a Judge is warned and the payment goes through. There is no take-out here, since the House group's Take is already the place's owner's.

**Rejected.** Paying a sum in gold through `transferCoin`: its planner picks the coins and makes change, so a payer could not choose the coins and a barter place would refuse for want of change. A deposit (`stash`): it stamps the depositor, so the coin stays theirs. Coin the payer keeps at another place is not offered; that is a later extension.

*Cost.* A second coin-writing path beside `transferCoin` and `exchangeCoins`, built from the same `credit` and `takeCoin`. Walked live in TESTING.md, step 30.

## 2026-11-26 — A posting's details mask is its employer's, not the Judge's — SUPERSEDED IN PART 2026-12-25 (where it is drawn: `docs/henchmen/DECISIONS.md`)

**Ruled.** The eye control on a posting row (a place's sheet → Recruitment tab → Paid searches),
which flips whether players see the posting's candidate details, is drawn for the posting's
employer and for the Judge. A seat without the place's write relays the flip through the Judge's
client, which re-reads the sender's ownership of the employer, and the employer sees their own
candidates whatever the mask says (T-0821).

**New evidence** (the 2026-11-25 entry "A place's owner administers it" is under seven days old):
that entry kept "the details mask on a posting" among the Judge's secrets. The flag is not one.
The posting dialog draws its "Players see details" box to every seat that can create a posting, so
the employer sets the mask at creation; only the flip after it was the Judge's, which left an
employer able to set the mask and never undo it, and masked from their own candidates while it was
off (T-0821, read in code on 2026-11-25). The owner's standing rule follows Foundry's permissions
with only the Judge's secrets excepted ([repo DECISIONS](../DECISIONS.md), 2026-11-26), and a
setting the employer makes is not a Judge's secret.

**Rejected.** Keeping the flip the Judge's and taking the box out of the posting dialog instead: it
removes a choice the employer already makes.

*Cost:* a Judge can no longer hold a player's own posting masked against that player; the mask
hides the details from the other players only.

## 2026-11-29 — Making a place, advancing the week and writing the table store follow Foundry's permissions — SUPERSEDED IN PART 2026-12-23

Applies the 2026-11-26 rule ([../DECISIONS.md](../DECISIONS.md)): creating a document reads Foundry's own permission, and a write reads the permission Foundry asks of it, never the role. Standing orders quoted there: "follow foundry permissions, don't invent new ones"; where the automation would refuse, a player is blocked and a Judge is warned. A seat that can do nothing with a control is not shown it, and the press itself also returns for a seat that reaches it.

- **Add child place** (a place's sheet → Contents → Add child place) is drawn to a seat that can edit the place and may create actors, the pair Split already asks (`canAddChild`). The child inherits the parent's ownership.
- **Create Place for Scene** (Scenes sidebar → a scene's context menu, and the Scene configuration's Place row "+") and **Create Place for a Region** (the Region window's Place row "+") run for a seat that owns the scene or Region and may create actors (`mayMakePlaceFor`), and the scene's two entries are drawn to that seat alone. The Region window's "+" is still drawn to every seat that reaches the row and does nothing for the rest. A place made with no ownership given opens to the table (`placeOpensToTable`), which leaves its maker an owner; the child of Add child place carries its parent's ownership instead.
- **Advance 1 week** (the header of a place sheet that has a market, beside Process time) is drawn to a Judge or a seat granted Configure Settings (`mayAdvanceTime`). It writes only the world clock, and Foundry keeps the clock apart from the other world settings, so a Judge whose Configure Settings was taken away still advances it. The module's own clock policy is unchanged.
- **The rules-table store** (`importDoc`, `removeDoc`, and the Ruledata Browser's drop, Edit and Revert) asks Configure Settings, as `setOverride` already did (`mayWriteStore`). A Judge whose world took that permission away is refused with the same words; the browser then draws no Edit or Revert, hides the drop tooltip, and warns on a drop. Materializing and removing the tables' documents stay a Judge's: core tests the role for the tables and folders they create or delete.

**Stays the Judge's:** the scene-link mirror hooks (the Judge's client repairs them), hidden occupants, the Judge's notes, and the things and keying surfaces (secret).

**New evidence** (the 2026-11-25 entry "A link needs every end it writes" is under seven days old): it left "making a place" the Judge's because it was "a world Actor create that this entry does not change", and did not weigh that Split and the storage manager's Create vault already read Create Actors, so the same sheet drew two creates by two tests. The 2026-11-26 rule's creating-a-document clause settles it.

**Rejected.** A role test beside the permission test: nothing in these writes is a Judge's secret. A new module permission or per-feature seat option.

*Cost.* A Judge whose world removed Configure Settings can no longer import or remove a rules table until it is restored. *Supersedes in part* the 2026-11-25 entry "A link needs every end it writes", its closing sentence on the new-place button.

## 2026-11-30 — A room's occupants are put on the map as one group's stacks and as people's own tokens

The owner: "Build the entire ready to build queue. Build the deferred held by measurement and adventure effort"; and on groups: "groups should be able to persist through different travel modes cleanly." The ROADMAP row "Occupants deployed as tokens" waited for something that deploys a roster onto a scene and reads it back.

- **One `acks-extras.group` per place** (flag `occupantsOf` names the place), made when the first creature row is placed. The ticked rows leave the roster and the group's row takes their place in the same write, the way a lair rolls its one. A stack goes out through the group's own `deploy` and comes back through its `recall`, so a body is out once, keeps its hit points and wounds, and is counted fallen; and the group joins a formation like any other. Rows not ticked stay rows and can join later as another stack.
- **A person is its own token**, of its world actor (a library person is imported through core's own import), flagged `occupantOf`. A person is one body: a second press, or a second row of the same actor, never makes a second token on the scene.
- **Where:** the viewed scene only. The place's pin there, its Region, the middle of the map where the place is the scene, and the middle of the seat's view. Squares are filled outward from the anchor, held by walls and a Region and clear of tokens already standing; past the squares, bodies share one.
- **Defaults:** hidden is ticked; side is each prototype token's own (so a fallen body can still be searched).
- **Recall** runs each group's own recall on the scene and deletes the place's person tokens. It takes fallen bodies off too, so the window says to search them first while any is down.
- **A group of a place's occupants is not rolled.** Its counts come from the roster, so `rollRefusal` refuses a stack of a group carrying `occupantsOf` (`ACKS-LIB.group.roll.refused.occupants`).
- **Gates are Foundry's:** the place's ownership and the right to create tokens to place, the right to create actors where a group or a base is made, the group's ownership and the right to delete tokens to recall. A seat without them is blocked with its reason beside the button.
- **Surfaces:** the window "Occupants of {place}", the place sheet's Contents tab → "Who is here" (Place on the map…, Recall from this map, tags and stack lines), and the place token's HUD.

**Rejected.** Plain tokens (no remainder, no wounds kept, no count of the dead); creature rows kept beside a linked group (double headcount); a group per row (a room's fight split across actors); a group token at the pin by default (the Judge can already drag the group).

*Cost.* Deleting a room's group actor by hand loses those rows from that world copy; the row then reads as missing, as a lair's does.

## 2026-12-10 — Tables with a codec live in the RollTables tab again — SUPERSEDED 2026-12-10

The ruling is the importer's (`docs/importer/DECISIONS.md`, "2026-12-10 — An imported rules table is a world RollTable, its only copy, holding its own columns"); this records what changes for the location provider. The owner, 2026-12-09: "Compendium is intended for instanced data like an actor, equipment, ability, journal or scene. It was a misuse to shelve rules there".

**Ruled.**

- `ruledata-import` v2: `importDoc` writes a table that has a codec as world RollTables (`table-import.mjs`) and the rest to the `importedTables` setting; `removeDoc` deletes a document's codec tables with it; `listDocs` and `reload` list the hydrated documents too. `importDoc` answers with `{wrote, unchanged, held, refused}` and takes `decision` and `edits` for a repair's word on a Judge's edits.
- The registry's WORLD layer of a document is built in one place from both sources (`worldLayer`), at `init` from `game.data.tables`, from the setting's change, from `reload` and from every create, update and delete of a RollTable or TableResult on every client (`table-hydrate.mjs`, debounced per document id). `onTablesChanged` therefore fires on every client, not only the one that made the change.
- Materialization leaves a stamped table, and the folders above it, out of its sweep (`materializedIn`): a legacy root of the same name is never swept from under them.
- The 2026-09-10 move out of the sidebar (made on a user's report) is undone for tables that have a codec, since a table the Judge edits must be where Foundry's own sheet and directory reach it.

**Rejected.** A shelf for the table documents (a shelf offers no documents at `init`, its index holds no results, and the 2026-11-28 lib ruling forbids loading one at ready).

**Cost.** The RollTables tab holds one root folder, `ACKS Imported Tables`, with the documents' tables in it for as long as a codec exists; a world with a shelf copy from before keeps it until `materializeAll` deletes it on the next import.

## 2026-12-10 — Rule tables are viewed and edited in AcksRuleTableSheet — SUPERSEDED IN PART 2026-12-10

The importer's ruling (`docs/importer/DECISIONS.md`, "An imported rules table is a world RollTable, its only copy, holding its own columns") puts a rules table in the RollTables tab; this records the sheet it opens in. The owner, 2026-12-09: "Make non-rolled tables Tables where they can be viewed and edited ... want to deduplicate how this data is stored and reuse Foundry UI"; "Upgrading roll tables with more columns, data type validation, etc all within scope". On the design board (D-T): "Going to need edit tools for adding/removing columns, changing if it is rollable, as well as turning on type validation.  Swapping the backend for a more robust table management like sql is not out of line."

**Ruled.**

- `AcksRuleTableSheet` (`apps/rule-table-sheet.mjs`) extends core's RollTable sheet and keeps its Results and Summary tabs, Normalize, the result sheet and drawing. It is registered at `init`, not as the default; a table the import creates carries `flags.core.sheetClass` naming it (written on create only, like the name and the two switches, so a Judge who picks core's sheet keeps it). Core's sheet stays one click away in Foundry's sheet configuration.
- What it adds: a source line on a stamped table (cite, stamp id, the version in `run`); an input under each result for every column of the table's own set (a number, a checkbox, a select, a text field, or JSON text parsed on save), the Edited marker on a row whose stamp `sum` no longer matches `rowDigest`, and a mark and one line on a cell `unfitRows` names; a Columns tab (edit mode) holding the Rolled and Check values switches and the column list; open band ends read as open in view mode.
- The column set and the switches are written by `setColumns` and `setTableSwitches` and never by a raw flags write, so a removed column's values leave every row in the same write. A column set `columnProblems` names stops that one save and is shown on the tab; nothing else is refused here. The sheet posts no refusal and no "values do not fit" warning: `table-validate.mjs` owns both. A column the codec declares carries the "read by the module" tag and can still be removed or retyped.
- Rolled off shows "Not rolled" where the formula stands (the view header and the Summary tab) and offers no Draw and no Reset. Core's render reads the Draw button whenever the footer renders, so that one button stays in the markup, hidden.
- The orchestrator's picks, drawn on the owner's note and standing unless the owner corrects them: add and remove happen in the form and are written on Save; a structured column is JSON text, and text that does not parse is stored as the string; the Edited marker and the source line are plain rendering of the stamp; an unfit stored value is drawn as text so a save that did not touch it never rewrites it.

**Rejected.** A confirm dialog per column change, and a lock or refusal on a column the module reads (the owner, 2026-11-24: "Stop reinventing wheel, owner can use the controls, don't hard code permissions unless explictly asked"): the Judge may remove or retype it, and the rules then read it as blank. A second store for column definitions beside the RollTable, and anything toward SQL: the backend stays RollTables.

**Cost.** Check values refuses a structured value only for what is not plain data: `fits` accepts any string for a `json` column, so text that does not parse is stored as the string and is not refused; the sheet marks it. A sheet's inputs are laid out for the columns a table has, so a table with many columns wraps its row's inputs.

## 2026-12-10 — Tables with a codec live in the rules compendium — SUPERSEDED IN PART 2026-12-23

The ruling is the importer's (`docs/importer/DECISIONS.md`, "2026-12-10 — A rules table is a RollTable in the world's rules compendium, loaded when it is read"); this records what changes for the location provider. It supersedes "Tables with a codec live in the RollTables tab again" (this file, under seven days old; the new evidence is the importer entry's load gate and the owner's words), and in part "Rule tables are viewed and edited in AcksRuleTableSheet", whose sheet now opens from the compendium.

The first entry rejected a shelf on three grounds, answered here: a pack offers no documents at `init` (no codec table is read then; a table homed in the world would be read from `game.data.tables`, and none is yet); its index holds no results (the index is read for stamp ids, and the results arrive by `_id__in`); and lib 2026-11-28 forbids loading one at `ready` (nothing loads the rules compendium at `ready`, and a read loads one table's documents).

**Ruled.**

- `ruledata-import`: `importDoc` writes a codec table into the rules compendium (`table-import.mjs`); the `importedTables` setting keeps only the tables with no codec until it retires; `listDocs` and `reload` answer from what the pack's index holds.
- `table-source.mjs` (the hydrator, renamed) is the registry's source: `present` answers from the pack's startup index with no server call; `ensure` loads a table's members by id and decodes them into the WORLD layer; a create, update or delete of a table this client decoded re-decodes it, `updateCompendium` drops one whose member left the index, and a deleted pack drops every layer.
- The sidebar sweep no longer skips stamped tables: no codec table is in the sidebar.

**Cost.** A player's seat holding a table when the Judge deletes the compendium keeps its copy until that seat next asks the source, or reloads.

## 2026-12-10 — The Ruledata Browser projects no RollTable — SUPERSEDED 2026-12-23

The owner, 2026-12-09: "Compendium is intended for instanced data like an actor, equipment, ability, journal or scene. It was a misuse to shelve rules there." Example: after Import Everything the library's RollTable shelf holds no table the module made, the magic-item lists are RollTables of the rules compendium instead, and the Ruledata Browser's Export on a table that has no codec makes a JSON page and never a RollTable.

The importer's ruling is "2026-12-10 — The magic-item tables are RollTables of the rules compendium, and a list cites its own pages"; this records what changes here. It supersedes in part the rows of "In force" it names, and nothing under seven days old.

**Ruled.**

- `COLUMN_GRIDS` held the magic-item chain's ten rows and no other, once `magicItemTables` had codecs. The projection path leaves `table-docs.mjs` with it (`rollTableSpec`, `parseRollTable`, the field and band text, `ensureFolders`, the create, update and current-ness helpers, `isRollable`, `reshapeJson`, the slice cases of `entryData` and `editableData`), and the Browser's rollable branch: an entry is one table, `exportEntry` writes a JSON page, `parseDrop` refuses a RollTable, and the kind column always says JSON page.
- `materializeAll` deletes every flagged RollTable and its flagged folder tree, on the shelf and in the sidebar, tables before folders, loading a cold shelf first, and then writes the JSON pages. A pass that finds none writes nothing.

**Rejected.** Keeping a RollTable export for a table that has a codec, which would be a second copy of a table that is its own document.

**Cost.** A Judge who dropped a hand-made RollTable on a Browser row to override a table can no longer: edit the table's own sheet in the compendium, or drop a JSON page.

## 2026-12-19 — One Catch up button, and a place's switches on its Settings tab

The owner, 2026-12-19, on the audit of the place sheet's buttons and macros: "Accept all those recommendations".

**Ruled.** The sheet's header has one Catch up button, which settles hiring and trade; it replaces Process time and both Process due work buttons, and a macro does the same at every market. Gone: Reload, Advance 1 week (superseding that row of the seat ruling above), the header's Add a market, a gate's Enter button (its market link opens the Ventures tab), and the macros Enable and Disable Storage Here. The Storage tab turns storage off as well as on. The market's switches are on the Settings tab.

**Cost.** A Judge who skipped a week from a market's header uses the calendar.

## 2026-12-23 — The Ruledata Browser, its overrides and the stored setting are gone

The owner, 2026-12-22: "Delete old tables, delete old read path (so even edits are lost), rip the bandaid (and extra code maintenance load) off." and "Yes, full migration once replacement is 100%+". An example: a Judge who set the unarmed strike's die in the Browser finds the imported figure in force again, and sets it on that table's own sheet.

Supersedes "The Ruledata Browser projects no RollTable", and in part "Tables with a codec live in the rules compendium" (the setting) and "Making a place, advancing the week and writing the table store follow Foundry's permissions" (its rules-table store). The two of 2026-12-10 are over seven days old.

**Ruled.**

- What the Browser did and the compendium did not was built first: **Restore the book's values** on a table's right-click menu (Revert), **Edited Rules Tables** in the compendium's window controls (the override badge and count), and `openRulesTables`, which the Treasure tables buttons call (the Browser's `focus`).
- `PRIORITY.OVERRIDE` is gone. A Judge's figure is a row of the one stored table, marked `edited` at decode, and `citeOf` answers null for it as it did for an override, so a surface that names the page or the Judge needs no second test.
- The `importedTables` setting is neither registered nor read. The next import that fails nowhere deletes its stored document whole, overrides included, with the raw tables an earlier release wrote in the compendium.
- Restoring takes the book's value only for a table that run read. An importer hands back the document's other tables as the layer holds them, and taking one of those would stamp the Judge's figures as the book's.
- `ruledata-import` is v3: `setOverride`, `materializeDocs`, `countMaterializedDocs` and `removeMaterializedDocs` leave it. A table with no stored form is refused.

**Rejected.** Carrying the overrides over into the tables' sheets, which the owner's words rule out. A confirm before a restore: nobody asked for one, and the entry touches one table.

**Cost.** Figures changed in the Browser stop applying at the update and are typed again by hand. The journal "ACKS Ruledata (Imported)" of an earlier release stays in the world with nothing reading it, until Remove ALL imports or a Judge deletes it.

## 2026-12-23 — An import asks about the rules tables a Judge changed

No words of the owner's name this; the rules-table migration's own list held it ("Make a re-import really ask before it replaces your edits"), and these rulings are the session's. An example: a Judge changes a figure in a row and imports again; the figure stays, and the import ends on a window showing it beside the book's, with an unticked box.

**Ruled.**

- An import still writes over no change of the Judge's. What it held is asked about once, when the outermost run ends (`noticingOwed`), and never awaited, so an import left alone finishes with the question open. Nothing is ticked, and a closed window keeps everything.
- A ticked change is written from what the import read, so no book is read again, and what is built from that document is applied again.
- A table's die and description are held too. The stamp keeps no record of either, so one that differs is asked about, except a die that still follows from rows nobody changed, which the import moves with the rows.

**Rejected.** Stopping the import until the Judge answers, which would leave Import everything waiting on an empty chair.

**Cost.** A change the Judge keeps is asked about again at the next import that reads its table.

## 2026-12-24 — Creatures wait as lines on a place, and a lair rolls a line

The owner: "wandering and room encounters that can live in the room inventory instead of on the map". Asked what to build first, they picked "Rooms and wandering first". Example: a wandering throw draws seven imps, **Keep it here** writes one hidden line of seven on the room, and no group and no token exists until they are put on the map.

**Built.** A roster row carries `lair`, and a creature with no life of its own may hold two rows (`standsAgain`), found by their index. A lair's roll writes one hidden row marked `lair`; `lair.group` is still read, so a lair rolled in an earlier release counts as rolled. This narrows "A lair rolls its monster's lair encounter on entry" (importer, 2026-11-14): it still rolls once and only in the world, and makes no group. A drawn wandering table posts its creatures with their counts (`encounter-lines.mjs`).

**Chosen in the building, not by the owner.** A creature that prints no number counts one and the card says so. A kept or placed encounter offers neither button again. A party standing in no place can only put them on the map. A lair's row is not rolled again until it is taken off. A template's variant is made an actor when its line is kept or placed, or its lair rolled, and not before. A throw made at the party's base stands at the base's token, for the place and the map both.

**Cost.** Two rows of one creature are told apart by position, so a press on a list that moved since it was drawn writes nothing and redraws.

## 2026-12-24 — A pool is counted on the place that holds it, not on the table

The owner: "pick without replace. It rolls based on what's left, in this case 3 times each room is
entered, and then removes them from the table count." Foundry's own draw without replacement marks
a whole row as drawn, on the table, so it can neither count bodies nor serve two places. A row's
weight is the count instead, and the bodies out of the pool are listed on the place that holds it.

Rejected: a list on each room, since deleting a room would put its dead back in the pool.

## 2026-12-25 — Games stand on a place, on one bill for every book

The owner: "Mini games like the arena getting their own UI is great, not just for AX modules", and, of the drawings, "B, the poster". Then: "Can you check the gladiator axiom and use that to enhance the AX3 games being built?"

**The session's reading, not the owner's words.** An odds pair is the chances for the first side against those for the second, so a bet on a side at 3 to 1 wins a third of its stake. A bout with no printed odds has none and takes no bet until its fighters have figures or a Judge writes them: AX3 prints none for its bouts to the death or for the pit fights. A bet is paid at the odds it was made at. A fixed bout goes to the side that costs the house least. AX3 leads where the article differs: no cut is taken and a bet reaches the bout's value, unless a Judge writes otherwise.

The owner: "Avoid putting art into places about specifics unless it is of that specific subject". The book's pair of fighters is the bill's scenery; once a fighter brings a portrait, each side shows its own fighter or none.

**Rejected.** The article's own bet limit and cut as defaults, since AX3 prints neither.

## 2026-12-25 — A gladiator school stands on a place and is run from its keeper's purse — SUPERSEDED IN PART 2026-12-25

The owner: "I need a working gladiator school".

**Built.** `system.school` on a place, beside its games. Fighters are world actors, so a record (`ringRecord`) follows a fighter from one place's games to another's. A rent or a contest at the games is settled once, and the money goes to a ledger of the school's own.

**The session's reading, not the owner's words.** AX3 leads where the article (AXIOMS 4) differs. Where the games pay the winner, the school owes no prize. A fighter sent to the death who loses is slain. Short staff, too many contests in a year and a contract fought out are marked and refuse nothing. The town's monthly spending is shown and caps no rent, since a champion's printed fee passes one school's part of it. A player's press follows the terms, and a figure sent with it is ignored.

**Not built.** The article's uprisings. The crowd's verdict, experience from the ring and sponsoring: see the next entry.

## 2026-12-25 — The crowd judges the beaten, and a sponsor pays for games

The owner, asked whether to build both: "Follow RAW options".

**Built.** What becomes of a loser is said for each way to fight and each contest: nothing more, the crowd, or death. The crowd is thrown for on the place's own table, whose results a Judge gives a meaning. A sponsor's plan is kept on the place until it is paid; its cost is a row the domain's month counts with the liturgy, for morale only, and the treasury pays nothing.

**The session's reading, not the owner's words.** A win teaches by Hit Dice (RR 310) unless the setup says by worth, which is AXIOMS 4's rule. Only a sponsor a player owns decides for an undecided crowd; for any other it is thrown again at once. The schools send those who fought least, the cheapest first, and pair the nearest in worth, from two schools where they can. The difference between two sides is measured on the greater. A player's plan never prices anybody. Games that were there before keep "nothing more", since AX3's races and wrestling have no crowd to ask.

**Rejected.** Moving a sponsor's cost through the treasury: the sponsor may be anybody. Refusing a contest that breaks the custom: it is marked.

**Not built.** The article's uprisings, mortal wounds before the verdict, morale in the ring, and the traditional pairings of fighting styles.

## 2026-12-25 — A gladiator school is a faction seated at a place

**New evidence.** The owner, after the entry of the same day that put it on the place: "The school is type of faction, no, so it should share design style", and of its drawing "should borrow and share back more between the two".

**Built.** A faction of the kind `school` holds `system.school`; its leader is the keeper and its seat the place, which only lists it. Its log, staff wages and months paid are the faction's own. What the entry before says of rents, throws, records and the keeper's purse stands.

**The move.** At load a Judge's seat makes the faction, reads it back, repoints bookings and sponsors' plans, and only then empties the place. Broken off anywhere, the next load finishes it. A place's school that an import can match goes into the book's own organisation.

**The session's choices.** Fighters and staff stay the school's own rows, never copied into the members. A wounded fighter may still be rented, one ordered to bed waits until a Judge says otherwise. Whoever runs the school sees who is wounded, though they may not open that sheet. The keeper's player is made an observer of the faction.

**Rejected.** Keeping both homes and reading either: two lists that drift apart.

## 2026-12-25 — A place can burn, and what hangs on it follows

The owner, of the tool that keeps an organisation's hidden standing: it "also probably needs to hold the status of the SO, whether it is burned down or not", "and other unique to that module rules".

**Built.** `system.fire` on any place: standing, burning or being rebuilt, the throw on a party's return, its tables of cause and blame, and the two encounter tables of its town. The town's own link is never rewritten; the reader swaps the pair (`encounterTableDue`), so both tables stay where a Judge put them.

**The session's reading, not the owner's words.** The state is the place's, not the organisation's: two parties find the same ruin, while the hidden standing is each party's own. A return is asked about by a card with the throw on it, never thrown unasked, because the module cannot tell a return from the wilds from a short walk below the town. The true cause goes to the Judges alone.

**Open to players.** The owner: "The who is blamed and the carousing should be player visible". What a blame table hides from players stays with the Judges. And: "ON FIRE is not a secret, it's a secret that it will switch to that state when they go to visit", so a throw that burns the place is kept (`due`) until a Judge says the party goes there; a carousing result burns it at once, since they are there.

**Rejected.** Swapping the table on the district: a hand that changed it meanwhile would be overwritten.

## 2026-12-25 — A place has two menus, and a stay is kept in the character's journal

The owner, of the lodging menu: "showing the head shot in the lodging and unlocking the full portrait in the player journal with the when and the result after the roll (but not the formula to protect the TOM) should cover the spicy plus game effect balance". And of the pick: "Make it a select one option then instead of the select more than one."

**Built.** One field shape used twice, `system.carousing` and `system.lodging`, and one engine that is told which. The head shot is the person's token picture; where that is the full portrait, an outline stands in.

**The session's reading, not the owner's words.** The journal is kept for both menus. A menu with no outcome table only takes the money and banks no reserve XP, because RR 311 counts only money that buys no other benefit. A night with neither a person nor a result leaves no page.

## 2026-12-26 — A fire goes through three pages, and gold speeds the rebuilding

The owner, of the pages: "When fire is active it is unhidden and the first two hide. Then it moves to blame and rebuilding as the two tabs available. Then the cycle repeats." Of the cause: "cause is gm secret level". Of the day it opens: "Is this public knowledge? Aren't there PC actions to adjust this", and "Use ACKS building construction rules for gold to speed it up." Of the title bar: "The portrait should be the leader (the madame in this case) if the location is shown in the art".

**Built.** The pages stand on the place and on the window of a faction seated there. The rebuilding is a work of `system.works` like any other (RR 174-175); the day it opens is worked out from it and never stored. The house's own people are a crew row that builds the cost in the weeks given, so the printed length holds until somebody pays. Blame is thrown when the fire is out.

**The session's reading, not the owner's words.** Hired workers are paid ahead for their days, so no wage falls due later; a Judge is told when they are paid past the opening. The house's own people need no supervisor (RR 174). A player's purse is looked at before the limit on materials, whose refusal hints at the cost. A choice is made once by each party, or by a character who marches in none, and everybody reads it; what it is worth moves the hidden standing, which players never hear of. A deed is tied to the choice and to the row of the blame table met, because to stand up for one is worth the opposite of standing up for another.

**The leader's picture** is read when the window is drawn and never written; a picture set by hand wins.

**Rejected.** A second counter of days beside the work: the two would drift apart.

## 2026-12-26 — A place's secrets have pages of their own, and who returns wakes at dawn

The owner, of the fire: "cause is gm secret level". Of the curse: "Probably need a tracker for who revives here due to the curse, gm secret again". Of the building: "And later, this is also a dungeon entrance iirc". Of the encounter tables: "These don't belong here, they belong in dealings". Of the hidden standing: "The TOM is a reusable secret status tracker".

**Built.** `system.returns` and `system.ways` on any place, and a tracker on any faction that reads the standing ledger's hidden rows. A player's seat gets none of the tabs. It gets one page, the ways one of its sides has found, and only once there is one.

**The session's reading, not the owner's words.** The list writes a death down from the mark of death itself, whoever put it on, and the next dawn takes the mark off and gives full hit points; moving the body is the Judge's. Somebody won over still wakes. Once the curse is broken no death is written down, and whoever was dead by then wakes one last time. A way is found by a side, a party or a character who marches in none, as a choice in a fire is made. A deed says when it is offered, and one that does not is offered by the choice it is tied to. Of several factions seated at one place, its pages stand on the one its menus name.

**The limit.** A page is kept from players, not the data under it: Foundry sends an actor's whole system data to every seat that may see the actor.

## 2026-12-26 — A night of carousing turns the deeds over once

**The session's reading of the book (OYS 25), not the owner's words.** The deeds turn over once the outcomes of a night are known, so everybody of the night rolls on one total. The first roll writes the turning row, and the rolls after it take the night's moves back out (`factions/night-logic.mjs`), so nobody has to say when a night is over. A dawn ends a night, and so does somebody rolling a second time. **Rejected:** turning over at dawn, which never comes in a world whose clock nobody moves.

## 2026-12-30 — A room's occupants fill the room first

- **What:** put out at a pin, occupants take the squares of the place's own Region on that level before any beside it, and start in the Region where the pin stands outside it. A map prints a small room's number beside the room, so its pin stands there too.
- **Rejected:** making the Region the window's first choice: it never spills, so a room smaller than its group would hold bodies on top of each other.
- **Cost:** a pin moved off its room by hand no longer moves where its occupants start; "Middle of my view" does.

## 2026-12-30 — A pin inside another place's Region is the closer place

**The owner**, asked whether the small room's own pin should win: "Yes fix".

- **What:** within reach of a pin that has no Region of its own and stands inside the Regions holding the spot, `placesAround` names the pin's place first. So Search here opens it, and a drop, an encounter line and a handled thing at that spot go to it. Elsewhere in the room the room is first, as before (`docs/scene-search/DECISIONS.md`, 2026-11-18, "Which Region a drop makes a place of").
- **Rejected:** a token before a Region everywhere. A footprint reaches a square past itself, so a pin beyond a wall would take the room beside it.
- **The session's addition:** of two places' Regions over one spot the smaller is first, as encounter zones already go, so a small Region a Judge draws inside a room is found too.
