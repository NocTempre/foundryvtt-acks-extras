# Treasure — how it works now

A table turns treasure over in one window, and a Judge builds the pot behind it.
Source: `scripts/treasure/`, lang root `ACKS-TREASURE`, CSS `acks-extras-treasure-*`,
namespace `acksExtras.treasure` (`newPot`, `findPot`). Rulings and their
counters are [DECISIONS.md](DECISIONS.md); what is not built is
[ROADMAP.md](ROADMAP.md); the live recipe is [TESTING.md](TESTING.md).

## The pot is one core `pile`

A pot is a core `pile` Cards document, GM-only through staging. Its flag
`flags["acks-extras"].treasure` (`pot-logic.mjs` `normalizePot`):

| Key | Holds |
| --- | --- |
| `phase` | `staging` → `open` → `closed` |
| `mode` | `judge` or `table`: who rolls. In `table`, the Judge's Open offers a pot whose deal list is undealt instead of dealing it (see "Table mode: the offer"); `judge` opens as it always has |
| `offered`, `offeredLair` | whether the Judge offered the staging pot to the table, and whether the Judge confirmed the lair warning at the offer; both clear when the pot opens or the mode changes |
| `dealt` | the key (`dealKey`: the list's letters, once per hoard) of the deal list a Deal last rolled; the list reads as dealt while it still has that key, so an edit makes it undealt |
| `flippers` | user ids that may turn cards, or `null` for every seat that holds LIMITED on the pile |
| `audience` | user ids given LIMITED sight at open; a record that no act reads (the relay reads the pile's own level, see "Opening, the relay and closing") |
| `order` | the card ids that are in the pot, **the authority** |
| `buckets` | `{add: [ids], replace: [ids]}`, the seed cards kept out of `order` until open |
| `replaced` | `[{seedId, struck: [lot ids], shortGp}]`, what each replacing seed took when the pot opened; empty until then |
| `messageId` | the doorway's chat message, so closing can rewrite it |
| `deal.toggles` | `{noMagic, forceCursed}`, both booleans, set while staging and applied at open |
| `partyId` | the party the aside lists and Quick grab shares among; nothing writes it, so `resolveParty` reads it while the roster lists it, else the only party the roster has (see "The party aside") |
| `grab` | `{leftover: [{cardId, count, code}]}`, what the last Quick grab left: the card, the coin still unplaced (null for a whole card) and `tooHeavy`, `noRoom` or `failed`; null before any grab |
| `origin` | `null` on a hand-built pot; on a scene's pot `{kind: "scene", sceneId, placeUuid}`, and with it `{takeOff, carried, taken}` where bodies carried goods: `carried` maps a card to the body item it came from and `taken` lists the cards already settled (see "Search the fallen") |

Core lets any user create a Card in a pile. A Card whose id is not in `order`
(or a bucket list) is never shown by the window and never acted on by the
relay (`cardInPot`).

## A card

A Card is a core Card of the base type, face down: no `faces`, `face` null.

- `suit` and `back.name` are the pool a seat is shown (`item` for a magic card
  whose magic is not identified), `back.img` is an icon from Foundry's own
  `icons/` library, `value` is the band, written once when the pot opens
  (band 0 until then; see "Bands, backs, faces and deal toggles").
- Its truth is `flags["acks-extras"].card` (`normalizeTruth`): `source`
  `{uuid, data}` (a snapshot of the item taken at the deal, since the item may
  be gone before anyone claims), `pool`, `label`, `coin` `{name, cv, count}` or
  `valueGp`, `weight6`, `mask` (what a seat is shown of an item), `magical`,
  `detected`, `identified` (read from the live item at the deal with
  `magicKnowledge`), `bucket`, and `claimedBy`.
- A flip writes `faces: [apparent], face: 0` in one update (`flipUpdate`), so
  no core sheet shows a face before the card is turned.

Hiding is display-level. Every seat can read a Card's flag; what a seat is
**shown** is chosen by `cardView`, and no part of the design is a security
boundary.

## What a seat sees

`cardView(card, {isGM})` is the one function the window reads.

- A player's face-down card shows its pool, its band and no name, weight or
  worth. Its tooltip names the displayed pool's page reference and nothing
  else, so a seed cannot be told from a rolled card.
- A turned card shows the mask's name, or the card's own where none is set,
  with its stated worth (coin by count and rate, or a value card) or "worth
  unknown", its weight, and an Aura tag when the item's magic has been detected.
- A player is never shown `magic` as a pool until the item is identified in
  full; detection only adds the aura, and recognized (`partial`) stays an item.
- A Judge sees the truth, a Seed mark on a bucket card, the mask beside the true
  name, and a warning on an undetected magic card with no mask.
- The haul is the sum of the **turned** cards' stated worth; the Judge's pot
  value in staging is the sum of them all. Its tooltip lists each pool's part
  and the page reference.

## The window

`PotSheet` (`pot-sheet.mjs`) is a `DocumentSheetV2` registered for `pile` with
`makeDefault: false` and chosen per pot by `flags.core.sheetClass`
(`acks-extras.PotSheet`). Its one part scrolls at the part root; it names the
module's scroll-contract class and the drag corner comes from `lib/window-resize`.
The grid reflows (`auto-fill`), and the side panel wraps beneath the pot when the
window is narrow.

- **Players** (LIMITED, so not editable: `_toggleDisabled` is a no-op): face-down
  cards are buttons with an `aria-label` (pool, band, "face down"); a turned card
  has a Take button.
- **The Judge in staging:** items dropped on the pot become cards (a money item
  is a coin card, an item is an item or magic card, wearing the disguise it
  already carries), a value card is added through a prompt, **Add** and
  **Replace** buckets take dropped items as seed cards, and **Open to the
  table** opens the pot.
- **Take** goes to the one actor a player owns, or asks among several. A Judge
  is asked among every actor that carries goods and gets a warning for one no
  seat at the table owns.
- **A turned, unclaimed card drags** as `{type: "Card", uuid}`, to a member's zone
  in the party aside or to an actor's sheet (see "The party aside" and "Drag onto
  a sheet").
- A card turning changes its background colour and never moves; nothing plays
  under `prefers-reduced-motion`.
- The header counts what the pot holds: "In the pot: {n}" while staging, "You
  found {n} items" once open, with the number turned in its tooltip. No string
  the window shows calls an entry a card.

## Table mode: the offer

With **Who rolls** on Table and a deal list that no Deal has rolled
(`planTableOpen`; `listDealt` reads the `dealt` key), the Judge's **Open to the
table** offers the pot instead of dealing and opening it. The pot stays in
staging and unrolled, its audience gets LIMITED as at open, the doorway is posted
(opening keeps it), and `offered` is set. A lair warning that stands is settled
first, in the rail, with **Cancel** and **Open anyway**; the answer is stored as
`offeredLair`. An empty list, a dealt list or Judge mode opens as always.

A seat holding LIMITED or better on the pile is drawn a waiting panel where the
cards would stand (`tableWaiting`): a caption and one press worded with the
number of hoards only. The view that panel is drawn from has no card, bucket,
letter or monster in it, and the doorway reports nothing of a staging pot. With
no Judge connected the press is disabled and the line says why; the window
re-draws on `userConnected`.

The press is the relay's `deal` (`planTableDeal`): the sender's LIMITED is read
when the act arrives, the pot must be in staging, in Table mode, offered, with a
hoard listed, and a lair confirmation counts only from the stored `offeredLair`
or a Judge sender. The Judge's client (`dealOfferedPot`) runs the Judge's own
deal (`dealLettersIntoPot`, which records `dealt`), opens the pot with the
offer's doorway (`openPot`, so bands, forced flags, No magic and Replace and the
Judge's audit whisper are those of a Judge's Deal then Open) and says one line
authored by and spoken as the pressing user. A list already dealt (a deal landed
and its open did not) is opened without dealing again. The Judge's own Deal on
an offered pot takes the same path, under the Judge's name; on any other staging
pot it is the Deal it always was.

## Opening, the relay and closing

**Open** (`planOpen`): each replace seed takes the slot in `order` of the first
lot it strikes and the struck lots leave `order` (their Cards stay in the pile,
unlisted, so no window shows them and no relay act reaches them: see "The
replace planner"); a seed that takes no lot and every add seed land at random
positions in `order` (`placeAdds`, an injected rng), so no seed waits at the
tail; both buckets empty, and the plan is written to the flag's `replaced`; the pile's ownership becomes
LIMITED for every non-Judge seat and never OWNER, which would let a seat pass or
delete cards around the relay; the doorway is posted.

**The relay** (`pot-relay.mjs`, handler `treasurePot`, built over the world in
`pot.mjs` `createPotRelay`): every player act is `executeAsGM`, and the handler
authorizes on the attested sender (`runRelayed`), never on the payload. It
refuses a pot that is not open, a seat without LIMITED or better on the pile
or not among the `flippers`, a card not in `order`, a card of the wrong face, a
claimed card, a target that is no actor, and a target a player does not own.
The seat test is Foundry's own, `pile.testUserPermission(sender, "LIMITED")`
(the relay's `seated` dep), read when the act arrives, and a Judge always
passes it. The `audience` flag is the opening's record of who it gave LIMITED
to and is read by no act, so a seat a Judge sets to None after the opening is
refused and a seat given LIMITED afterwards is admitted. The in-flight key
`potId:op:cardId` is claimed before the first await (`potId:grab:` for a grab);
one request runs at a time per pot. A `grab` is the third op, below, and a
`close` the fourth, in the Close paragraph.

**A claim** builds an item from the snapshot through `disguiseData(data, mask)`
and writes `markets.detected: false` only where the card says undetected
(`claimItemData`); delivers through `deliverItems`; coin through `creditCoin`
(the card's own coin row, else the world's coin of that name from
`coinTemplate`, else nothing is written); a value card as `mintCoin`. The card is
marked claimed before its goods move, and the mark is cleared if the delivery
fails. Each card weighs its own document (`goodsWeights6`, lib's `weight6Of` on
the document's data), so a grab can place cards apart; `droppedGoods` gives one
document for any drop today.

**The doorway** is a chat message carrying only the pot's uuid. Every client
fills its count, haul and row of card backs from the live pile when it renders
and when a Card of that pile changes; no message is rewritten for a flip.

**Close** files what is unclaimed at a place through `lib/storage.mjs`
(`stockProvider` for items, `creditCoin`/`mintCoin` for coin, each marked as it
goes so a retry never files twice), rewrites the doorway as the record of the
haul, and deletes the pile by its own id with `{chatNotification: false}`.

Close belongs to the pile's owner. The window draws its Close control, and
offers the places to file at, from the seat's own ownership: Close shows where
`this.document.isOwner` (a Judge owns every pile) and the dialog lists the
storage providers the seat owns. `closePot` writes on a Judge's client; any other
seat's call is forwarded as the relay's `close` op (`requestClose`), which
refuses a seat without OWNER on the pile (`ownsPot` dep, read when the request
arrives, `notAllowed`), a pot already closed (`planClose`, `phase`), a staging pot
for a seat that is not a Judge (`phase`; the window draws Close on an open pot
only for that seat), and a named
place that is an actor the seat does not own (`owns` dep, `notAllowed`), and then
calls `closePot` inside the queue. A uuid that names no actor reaches `closePot`,
which answers `noTarget`. Opening gives a seat LIMITED and never OWNER, so a
player closes a pot only where a Judge has set that seat to OWNER of the pile in
Configure Ownership.

## The Judge's way in

**Scene controls → Token controls → New treasure pot** (a Judge-only button), the
**Compendium Packs tab → ACKS Extras Macros → Deal Treasure** macro (the same
call), or `acksExtras.treasure.newPot()`. A pot already made is reopened from the Cards
directory, whose open action uses the pot's own sheet.

## Search the fallen

Source: `search-logic.mjs` (pure) and `search.mjs`. When a combat is deleted, the
primary Judge's client records its **fallen**: combatants that are defeated
(`isDefeated`: the tracker's mark, the dead status, or hit points of zero or
below read through the token) and hostile (`isHostile`: the token's disposition
against the system's constant), standing on an actor (`fallenOf`). Each entry
holds the actor's uuid, its carried goods as snapshot truths (`truthsFromItem`,
the same snapshotting a dropped item gets), its treasure letter
(`system.details.treasure.type`, none when blank or "none") and its linked
table's uuid (`system.details.treasure.table`, a `@UUID[...]` link). A goods item
is a physical item or coin (`isGoods`), and never a weapon the monster sheet marks
as a natural weapon, nor a monster's weapon that states no cost (`isNaturalWeapon`):
that is the creature's body, and an imported attack row carries no flag.

The record rides on a chat card whispered to the Judges, in
`flags["acks-extras"].treasureSearch`: `{combatId, sceneId, fallen, opened,
drawnText, deal}`, and once a scene was opened from the card, what that opening made: `potUuid`, `placeUuid` and `lots` (`{key, thing, layer}`). A fight whose fallen hold nothing posts no card. The card's
**Search the scene** opens the scene search with the record
(`acksExtras.sceneSearch.searchHere`, which [scene-search's MODEL](../scene-search/MODEL.md)
describes): the fallen become the scene's bodies, their carried goods and
letters its haul, and no pot is staged by hand. `opened` is set once a scene
was opened from the card, so a card deals once; what a press on a spent card does
is in scene-search's MODEL.

- Each linked table is drawn quietly (`drawFallenTable`, over `drawQuietly`);
  item results become cards, text results are listed on the card
  (`drawnText`).
- A treasure letter is dealt by the scene's own deal.

**The card's Deal block.** The card records the four choices the deal reads as
`treasureSearch.deal = {style, special, metInLair, armsSetting}`, seeded when the
card is posted as `newPot` seeds a pot (`pot-logic.mjs` `seedDeal`: the first
style, special off, lair off, the posting Judge's last arms column), so the
choices have one home before any pot exists and nothing is remembered per user
beyond what a pot already remembers. `normalizeRecord` keeps them (`deal`, null
on a card that records none). On Search the scene, `ways-in.mjs` hands the record's
`deal` to `open`, `dealSceneHaul` passes `style`, `special`, `metInLair` and
`armsSetting` to `newPot`, and the pot that opens carries exactly the card's
choices; a press with no card, a card posted with none, or a reopened card asks for
none, and the pot starts as a hand-made one does (a column left out keeps the
Judge's last column; a blank one the card asked for wins). With Met in their lair
off the lair warning is raised once as the Judge's notice and the deal goes on;
with it on, it is never raised. The scene's deal rolls each letter's magic items
as a pot's own deal does (`deal.mjs` `magicRollerFor`, bound to the deal's style and
the pot's arms column, handed to `runLetterDeal` by `runHaulDeal`), so the arms
column the card chose reaches the roll.

The block (`search-deal.mjs`, pure half `search-deal-logic.mjs` `dealBlockOf`) is
built in the card's `renderChatMessageHTML` hook from the message's flag and drawn
from the shared options partial (`deal-options.hbs`, "The rail's choices are one
partial", below) under `search-deal.hbs`, with a `partId` minted per draw; the
card's stored content holds only an empty `data-field="deal"` slot (a card posted
before the block gets one above Search the scene). Every draw reads the flag, so
no state is held in the DOM, and a press (`dealStyle`, `dealSpecial`, `dealLair`,
`data-deal-arms`) writes the whole `deal` with `setCardDeal`, which re-renders the
card and puts focus back on the control pressed. The writer is Foundry's own
answer, `message.canUserModify(game.user, "update")` (common
`ChatMessage#getUserLevel` makes the author an owner and `Document#testUserPermission`
makes a GM one; a whisper plays no part, and no role is tested here). A seat that
answers false is drawn nothing. For a seat that answers true:

| Card | Drawn |
|---|---|
| scene not open, a body carries a treasure type | the four controls and, for a seat that may modify world settings, Treasure tables (`dealTables`: the Ruledata Browser on `TREASURE_TABLE_DOCS`) |
| scene not open, no body carries a type | every control disabled, under the visible line "No body here has a treasure type", its tooltip on a wrapper |
| scene open | no controls, the visible line "This card's scene is open" alone (`cardDealChoice` also refuses the write) |

With no arms grid imported the select holds its blank option and the page reference
alone.

**The Table control.** A body's linked-table chip is a button (`openTable`, its
uuid in `data-table`) that opens the RollTable's own sheet (`fromUuid`); it is
disabled where the uuid resolves to no table (`settleTableButtons`). A body with
no treasure type keeps its sheet button, which is how a type is set.

**The take-off** moves the goods: a pot whose `origin` says `takeOff: true` and
holds a `carried` map (each goods card's id to the `{actorUuid, itemId}` it came
from) owes each good to its body until its lot is found. Opening the pot takes
nothing. The scene search calls `takeOffBodies(pile, {cardIds})` with the cards a
check has just turned found (`scene-search/haul.mjs` `markSceneFound`), which
deletes, once per item, the goods of those cards that are still in `order` from
bodies that still exist (`planTakeOff`), and records the cards in
`origin.taken` first, so a card is settled once however often it is found or the
search is reopened. A pot whose origin does not ask owes nothing, whatever its
kind. The scene's deal writes the map before it opens the pot, keyed by the lot
key each card's truth carries (`scene-search/haul-logic.mjs` `carriedOf`), so
the order the cards were made in never matters. A good whose lot is never found
stays on its body, and closing the pot (which deletes it) loses nothing: the
pot's own flows act on found lots only (turning, claiming, Quick grab and the
close's filing and record all skip an unfound one). Nothing is posted to a player
until the Judge shows the scene. Why each choice: [DECISIONS.md](DECISIONS.md).

**The open-sheet control.** Each fallen row on the card carries a button, an
icon after the name, that opens the sheet of the body (`openBodySheet`; the
scene screen's body cards reuse it, see
[scene-search's MODEL](../scene-search/MODEL.md)). It resolves the entry's
`actorUuid` through `bodyActorOf`: the token's actor where the uuid runs through
a token (an unlinked token's own synthetic actor), else the document the uuid
names, else nothing. A body whose token is gone is nothing, never the world
actor the token was made from. Nothing is read off the sheet or harvested: it
is the entry point to the creature's own sheet and no more. The template always
renders the button, which a chat card's stored content cannot hide, so the render
hook settles it per seat (`settleSheetButtons`): removed for every seat that is
not a Judge's, and for a Judge's, disabled where the body resolves to no actor.
Each button names its row by `data-combatant`, the combatant id `cardRows`
carries. A card posted before this control existed has none.

## Quick grab

`planGrab({members, lots, paceWith})` in `grab-logic.mjs` is the pure planner of
who takes which lot so the party keeps moving as fast as it can, and the only
one: the relay plans again on the GM's client and never reads a plan from a
payload. A lot is a card's truth (`weight6`, and `coin {name, cv, count}` whose
`weight6` is the whole stack's). A member is `{id, capacity6, load6, casualty,
hasDocument}`: `capacity6` is the most the member can bear, `load6` what they
bear now, the room the difference. A casualty, a member with no document, no
stated capacity or load, or a pace with no figure takes nothing, and a note says
why.

`paceWith(memberId, adding6)` is injected and answers a rank, larger for slower,
that must not fall as the weight rises. In the world it is the `party-roster`
contract's `pace` (docs/lib/API.md), whose `rank` it returns, so core's
encumbrance steps never enter treasure and the planner states none: it finds
where a member's rank steps by probing `paceWith`.

The party's pace is its slowest member's. The plan:

1. The lots that can be placed at all are fixed first with only capacity
   limiting them. A whole lot heavier than every member's room is left with a
   `tooHeavy` note, and what exceeds the party's total room is left with
   `noRoom`.
2. Each party pace, from the fastest the members' own steps allow, is tried in
   turn. At a pace each member can bear up to where their rank passes it. Whole
   lots go heaviest first by best fit (the member left with the least room); with
   `EXACT_LOT_LIMIT` whole lots or fewer an exact search backtracks over the
   placements where best fit strands one. Coin then pours by whole coins into
   the room left, tightest member first, and a stack splits across members. The
   first pace that places the whole set wins.
3. A worst-fit re-pack at that pace (each lot to the member with most room left,
   coin poured to even what remains) replaces the plan when it places the same
   set at no slower a pace.

It returns `{assignments: [{lotId, memberId, count?}], pace, leftover:
[{lotId, count?}], notes}`; `pace` is read back off `paceWith` at the final loads.
Ties go to the lower member id and then to the earlier lot, so equal input gives
an equal plan.

### The `grab` op

Source: `pot-relay.mjs` (`grab`, `claimCard`), `grab-pot.mjs`, `pot.mjs`
(`partyFigures`, `splitCard`, `mayGrab`). The Judge may press it, and so may a
seat the pot opened to that owns at least one member of the pot's party
(`mayStartGrab`); the goods may land on members that seat does not own. The
members come from the roster read on the Judge's client, never from the
payload, which names only the pot. The window offers the button to exactly
those seats (`mayGrab`, read once per render).

1. `planGrabStart` refuses a pot not open, a seat without LIMITED on the pile or owning
   no member (`notAllowed`), and a pot with no turned unclaimed card
   (`nothingToGrab`); `deps.party` refuses a pot with no party (`noParty`).
2. The members are the roster's: `capacity6` and `load6` from lib on the row's
   `document`, a casualty at or below zero hit points, `hasDocument` false where
   the document is missing or its sheet lists no goods. `paceWith` is the roster's
   `pace(partyId, id, {adding6}).rank`. The lots are `grabLots`: the turned,
   unclaimed cards in `order`, a coin card carrying its coin row and its whole
   stack's weight. A value card weighs the coin `mintCoin` will deliver for its
   worth (lib `mintedWeights6`, each rate's coin from `coinTemplate` and its
   per-stone figure), and keeps its own `weight6` where a rate it needs states
   no per-stone figure; it stays one whole lot. The card's tile still shows its
   own weight.
3. `planGrab` plans; each assignment is carried out through `claimCard`, the code
   a Take runs, one at a time inside the queued request. A coin share smaller
   than the card's current count first splits (`splitCoin`, `splitCard`): a new
   turned card holds the share, the original keeps the rest, and the new id sits
   after it in `order`. The share is then claimed like any card.
4. What is still turned and unclaimed afterwards is the leftover, the plan's or a
   failed delivery's, with `tooHeavy`, `noRoom` or `failed`. It is written to
   the pot's `grab` flag and returned with the plan's pace as feet per turn
   (`speedOfRank`), the number of cards placed, and the members who took nothing
   and why.

### The party aside

Shown in the window once the pot is open, to every seat (`#partyContext`). The
party is `resolveParty`: the flag's `partyId` while the roster lists it, else the
only party the roster has, else none, and with none the aside is one line.
Otherwise it holds the caption, one zone per member, **Quick grab**, a "Party
moves" readout and, only when a grab left something, a leftover line.

- A zone shows the member's name, speed, a load bar and "load of capacity · items".
  Speed is the roster's `pace` read with nothing added; the load and capacity
  are lib's `load6` and `capacity6` of the member's document. A figure the actor
  or the roster does not give is a dash. A member with no goods-bearing sheet is
  shown dashed with a note and takes no drop; a casualty is noted and takes no
  share of a grab but takes a drop. Each figure's tooltip names its parts and
  cites the page; with nothing behind it, the page alone.
- "Party moves" is the slowest speed among the members who are not casualties,
  read live. A member the planner leaves out for want of a stated capacity or
  load still walks with the party, so it counts here and can make this slower
  than the plan's pace. The leftover line lists the
  cards of the last grab still in the pot; its tooltip gives each card's reason.
- A drop on a zone sends `claim` for the zone's actor; the sender's ownership is
  the relay's to refuse, and the refusal is shown as a notification.
- At a narrow width the aside drops below the pot, as the staging panels do.

### Drag onto a sheet

`sheet-drop.mjs` (`createCardDrop`, wired in `module.mjs`) is the
`dropActorSheetData` hook. A drop of `{type: "Card", uuid}` whose Card is in a
pot's `order` returns `false` at once and sends `claim` for the sheet's actor;
the relay's answer is shown, a refusal included. Any other drop is left to the
sheet. It reaches the sheets that fire the hook (the system's and extras'
character sheets); a sheet that overrides `_onDrop` does not (ROADMAP).

## The share-out

Source: `divide-logic.mjs`, `pot-relay.mjs` (`divide`), `pot.mjs` (`findsFor`,
`mayDivide`, `divideFinds`, `partyFigures`), `lib/share-out.mjs` (the planner),
`pot-logic.mjs` (`apparentLotWorth`). The pot is what a party divides by
shares (RR ch. 4): it records what was found, who took which card and the worth
each card counts for. The contract `treasure-finds` (docs/lib/API.md) is the
only way the rewards window reads or divides it.

**What is counted.** A lot is a card the pot lists, a scene has found, a seat has
turned and no earlier division marked `divided`. A face-down card is not a lot:
the answer says how many remain. A lot's worth is its own (`apparentLotWorth`:
stated, else its mask's cost, else a magic item's apparent value or an arm's base
and masterwork cost, else the item's cost; never a magic item's true cost) unless
the user's figure replaces it; a coin stack is worth its coins whatever a figure
says. A seat that is not a Judge is told a worth read from a magic figure as the item's
cost until the card shows as magic, so a figure never says what a card hides.
A card a member holds counts against that member, unless it has no worth, which
leaves it unmarked to be given one. A card held by someone who
is no member of the party, or filed at a place, is listed and not counted, and so
is a card the user keeps out of the count.

**What `divide` does.** It is the relay's sixth op, in-flight key
`potId:divide:` (no card in the key). The sender must hold LIMITED on the pile
and be the Judge or own every member of the pot's party, the roster read on the
Judge's client through `party-roster` and ownership tested on each row's world
actor; a row with no actor refuses a player. `planDivision` builds the
planner's input from the pot as the queue leaves it and the user's figures
(shares, worths, picks, counts, what each member holds outside the pot), and
`planShareOut` plans. A member whose sheet lists no goods is planned with no
share and is poured nothing; a member given no share is listed and takes nothing;
a share of zero leaves a member out. The relay then carries the plan out: an
unclaimed lot picked for a member goes whole, a coin stack is poured by whole
coins to the planned members (`splitCard` for any part but the last), and each
hand-over is a `claimCard`, with no `anyTarget`, so a seat gives only to actors
it owns. Each card is marked `divided` as its claim lands, and so is every card
a member already held that the plan counted, so a second division counts what
the first did not and moves nothing of what it did. A coin stack's coins no
member's balance covers stay on the card, unmarked, and are poured by the next
division.

**What it leaves to the caller.** It moves no coin from member to member. It
answers the plan's settlements (who owes whom how many copper), the undivided
rows, what each claim did, and the face-down count. Where a hand-over failed, the
figures and settlements are planned again over what landed (`landedLots`), the
failed lot is left in the pot unmarked and listed, and `replanned` says so.
Reasons are codes and the window words them.

## Bands, backs, faces and deal toggles

Source: `pot-logic.mjs` (`rankWorth`, `bandsOf`, `dealOf`, `faceLook`,
`backIconOf`), `pot.mjs` `openPot`, `setDealToggle`.

**Bands rank a card within its pot.** A card's rank worth (`rankWorth`) is its
stated worth where it has one (coin by count and the coin row's rate, or a
value card), else its mask's cost, else the snapshot's `system.cost`, else
nothing. A magic item nobody has detected never ranks by its own cost, which
would give the seed away: it ranks by its mask's cost (an intentional
disguise), else by the apparent value its snapshot carries (`apparentWorth`:
`markets.apparentValueGp`, the item's non-magical worth, which the importer
reads off its entry in the Judge's own copy, JJ ch.4), else, for a rolled arm,
its base's cost plus the masterwork cost (`apparent`, below), else as nothing.
Its band is therefore the band of the item it passes for. A find with no snapshot
(a named placeholder) or with no figure ranks as nothing, and no figure is
written anywhere: the pot shows an item's band, never its worth. `bandsOf` gives each
worth `floor(BAND_COUNT × the number of strictly lower worths ÷ n)`: equal worths
share a band, a pot of one or of equals is band 0, and no band is out of range.

**An undetected arm ranks at its non-magical base plus masterwork** (the owner,
2026-11-18: value is based on the non-magical version of the item, though almost
all magic items are masterwork quality at a glance unless disguised
intentionally). A pot carries an arms column, `deal.armsSetting` (a setting key
of the Tome's arms grids, or blank), kept in its deal state beside the style
and set by `setDealOption`, which also keeps it on the Judge's user as the
default the next new pot opens with. A column only types: `rollMagicTruths`
passes it to the roll (`magic-item-roll` v2), and a pot with none rolls no type,
so a row linked to a grid or to the weapon-kind list stays unpriced while a row
linked by name is priced all the same. For each rolled arm, `apparentOf` names the arm
(the type rolled, else for a row linked by name the words before its first
signed figure) and finds its base among `armsBases`: the library's minted
weapons (type `weapon` under `def.weapon.*`) and minted armour and shields
(`def.armor.*`), by their import stamps and never by name; barding, helmets and
ammunition (stamped, and priced per projectile) are never bases. A weapon is
found through the weapon seam (`keyForName` over the name's forms), then by a
shared name form, then by `lib/vocab.mjs` `leadingNameHit`: the label's first
words, a period standing for a cut-short word, two words at least, exactly one
base fitting. A row that is no arm (a ring, a cloak) finds none. The base's
kind picks the masterwork tier (`ARMS_TIER`: a weapon `weaponBoth`, armour and
shield `armorAC`), whose `costAdd` is the equipment feature's `masterworkFigure`.
`armsSeam` reads those from the shelves' indexes (`libraryDocsWhere`: the minted
weapons and armour by `isArmsBaseRow`, and the variation documents), never a
whole shelf, and `rollMagicCards` reads nothing at all when the truths it is
handed hold no magic placeholder (`holdsMagicPlaceholder`).
Both costs positive, the truth stores `apparent: {baseUuid, baseGp,
masterworkGp, type?}` at the deal (`type` is the grid's cell, where one was
rolled), since bands freeze at open; otherwise nothing is
stored, nothing throws, and the card ranks as before. `rankWorth` reads the sum
(`armsWorth`) after the mask's cost and the snapshot's apparent value, and the
sum is never stored, so it is no card's price and no market's figure.

`BAND_COUNT` is four, a design constant and no printed figure. Bands are
computed once, over the cards the pot will hold (`order` and both buckets, after
the toggles), in `planOpen` and written to each Card's `value` by `openPot`
before the pile opens; nothing recomputes them. While staging, `withBands`
previews them on the Judge's tiles.

**The back** of a face-down card is the band's colour (the four band tokens in
`styles/treasure.css`, lighter for lower) with a white icon, the pool's label and the band as pips (`◆` repeated), so colour is never
the only cue; the band name is also in its accessible name. The icon is the
displayed pool's (`backIconOf`), except that a magic card whose magic is detected
or identified wears core's aura icon, and an identified one is also labelled
magic. An undetected magic card's back data is its plain twin's, field for field
(`cardView` carries every input the back is worded from: `backIcon`, `backKey`,
`auraBack`, `band`). A detected one's accessible name adds that an aura was
detected.

**A turned card's face** takes its colour from `faceLook`, which feeds
`magicKnowledge` and `curseKnowledge` an item shaped from the card: the card's
own `magical`, `detected` and `identified` (read from the live item at the deal,
so a variation inside it counts) and the snapshot's `markets.cursed` and
`curseKnown`. A seat is shown `cursed` where `showCurse`, else `magic` where the
magic is known and identified in full, else `plain`; recognized stays `plain`. The Judge's tiles read
the truth: magic or cursed whether or not anyone has been told, face down or up.
A cursed face's tag reads "Cursed".

**Deal toggles** are buttons with `aria-pressed` in the staging panel beside the
pot (below it when the window is narrow), stored on the pile as
`deal.toggles` (`setDealToggle`, staging only, Judge-only), applied by `planOpen`
through `dealOf`:

- **No magic** strikes every card whose truth is magic, undetected and seeded
  ones included, from `order` and both buckets, and deletes those Cards. A pot
  built by hand has no roll to skip, so this is what the toggle does there. A
  staged tile it will strike says so.
- **Force cursed** sets `markets.cursed` on the snapshot of every magic card
  that remains, and `curseKnown` as well on a card identified in full, which
  shows all of itself; a claim then creates the item cursed (`disguiseData`
  keeps the mark), and the table is shown the curse once it is known.
- A pot that the toggles would leave empty refuses to open.
- When any toggle is on, `openPot` whispers the Judges a card listing, per
  toggle, the true names of the cards it changed. No card is posted otherwise.

### How a card is dressed

Source: `card-art.mjs` (`backArt`, `faceArt`, `artTier`, `backDress`,
`faceDress`), spread into the context by `PotSheet` `#cardContext`.

**A back** is dressed from `backKey`, `band` and `auraBack` alone, so an
undetected magic card's back stays its plain twin's. The frame is a hairline at
the lowest band and a double rule above it, gold where an aura is detected;
lozenge corners join from the third band, lozenge breaks and a prismatic foil at
the last. A special pool's back is notched. Each ornament repeats the pips, so a
band never rests on colour alone. Grime runs the other way, heaviest on the
lowest band (`is-grime-3`) and gone at the top: the find comes out of the muck,
and the better it is the cleaner it shines.

**A face** is dressed from what the seat is shown (`look`, `poolKey`): a hairline
on plain stock, aged at the two lower bands; a double keyline with filled
corners and the magic foil for known magic; a heavy rule with hollow corners and
a still vignette for a curse, which never wears foil. A struck tile is dashed,
its name struck and its picture greyed.

**Textures are read, never drawn.** The grime, foil and vignette layers paint
only what `textureArt(kind, band)` finds through the same reader, asked
`{side: "texture", kind, band}` with `kind` one of `TEXTURE` (`grime`, `foil`,
`foil-magic`, `vignette`). A layer with no texture is not rendered, so the dress
falls back to its frames, corners, breaks and notch alone. The texture is set as
the layer's inline `background-image`; the stylesheet gives only the blend and
the strength (grime's opacity by band). No gradient, noise or filter stands in
for one: textures come from the Judge's book through the importer or are open
art with a recorded licence.

**Pictures** come through an injectable reader (`setArtReader`) asked
`{side, pool, band, kind?}`. Until the book-art library exists it is `noArt`,
and no art ships. A back asks by the shown pool and band only, never by kind or
the item's picture. A face asks by the kind (the item's cookbook id), which
`cardView` passes only where the face shows the true item, then falls to the
item's own picture where that is not one core draws for any item (`icons/`).
`artTier` sizes what it finds: a raster under the world art directory fills the
card, any other raster takes a framed slot, and an svg or nothing leaves the
lozenge. A reader that throws or answers a non-path finds nothing.

**A name-only disguise** never shows the true picture: `apparentImg` takes the
mask's picture, else the pool icon where a mask exists, and the item's own only
where there is no mask. The Card face every seat can read is written from it.
The claimed item keeps its true picture (`disguisePatch` writes `img` only from
a mask that has one), so the Judge's tile warns of it (`leaksPicture`).

## The replace planner

Source: `replace-logic.mjs` (`planReplace`, pure, import-free) and `pot-logic.mjs`
`dealOf`, which runs it once for the staging preview and for `planOpen`, so the
two cannot differ. A lot is a card in `order`; a seed is a card in the replace
bucket. Worth is `rankWorth`, the apparent worth the bands rank by: a masked
undetected magic lot counts as its mask's cost, and an undetected magic seed
with no mask cost as its snapshot's apparent value, or nothing without one.

The plan runs after the deal toggles, over the lots and seeds they leave. Each
seed in bucket order takes the **fewest** free lots whose worths cover its own;
among sets of that size the **smallest total** wins; a tie goes to the set that
comes **first in the pot**. A lot is taken whole, and a lot taken by one seed is
not offered to the next. Worths compare in hundredths of a gp. The search is
exact up to `REPLACE_NODE_LIMIT` nodes per seed, and past it keeps the best set
found, or the heaviest lots that cover, so a very large pot still plans.

- A seed worth nothing takes nothing. A seed the free lots cannot cover is a
  typed `shortfall` (`{worthGp, availableGp, shortGp}`) and takes **none**: no
  partial strike. `replaceWarning` gathers the shortfalls (`dealOf().warning`,
  passed on by `planOpen`), and `openPot` raises a warning on the opening
  Judge's client naming those seeds and the worth they add beyond the roll; the
  open proceeds.
- A struck lot is in `dealOf().struck`, never in `removed`, so its Card is kept.
  Bands are ranked over what the pot will hold, struck lots out.
- Staging shows the plan: a struck lot's tile reads "Replaced by <seed>", the
  seed's bucket row reads what it takes and how far over, with the figures in a
  tooltip, and the pot value counts the lots held and every seed. Both "Who rolls"
  modes take the planner's pick, since the staging design draws no tick control.
- At open the plan is kept on the flag as `replaced`, and the Judges' whisper
  gains a "Replace seeds" row listing, per seed, the true names of its lots, the
  overshoot or the shortfall.

## The hoard adapter

Source: `hoard-logic.mjs` (the engine), `hoard-map.mjs` (pure mapping),
`hoard.mjs` (the Foundry side). `dealHoard({letter, style, toggles, special,
roll})` returns `{truths, errors, cite, toggles, audit}` for one treasure type
in `classic`, `heroic` or `gritty`. Its one caller is the letter deal ("Dealing
letters", below). It reads the
imported `treasure` registry document through `lib/tables.mjs` and holds no
figure: with the document, the style's type table or the letter missing, it
returns no truths and one typed error (`not-imported`, `unknown-type`,
`unknown-style`). The rest of a hoard is dealt around any other gap, and each
gap is an entry of `errors` for the caller to word. A clause of a treasure-type
cell that does not read (a chance and a noun with no count) is refused alone as
its own error, and the rest of its cell is dealt. A Judge supplies a missing
figure by overriding the table in Imported Rules Tables (Settings tab → Game
Settings → ACKS II — Extras → Imported Rules Tables); the deal reads the
override layer over the import (`getDoc`), and no figure stands in meanwhile.

**Imported table to engine argument** (`mapHoardArgs`):

| Imported | Becomes |
| --- | --- |
| `typeClassic`, `typeHeroic`, `typeGritty` | `tables.type.rows`, the dealt letter's row alone; its cite is `citeOf` of the table |
| `typeUnits[style]` | `units.coin` by coin column, the first figure of each text; a column with none is left out and its coin errors `unit-missing` |
| `gemValue`, `jewelryValue` | `tables.values` |
| `gemDice`, `jewelryDice` | one kind per legend row, thrown on the row's `dice`, named by its `kind` in either number; the row's `list` names its special list, and a row with none takes the list at its own place (`GEM_LISTS`, `JEWELRY_LISTS`). A missing or short legend, a `list` that is not one of the column's keys (`legend-list-unknown`) or two rows on one list (`legend-list-duplicate`) skips its column and lists `column-skipped`, unless the dealt row's cell there is empty |
| `special`, `specialPer` | `tables.special`, only with `special: true`; the die is the one a list's own bands span (`bandDie`), a coin list's `per` the first figure of its text |

The kinds are not imported. A coin column is one kind, named by the nouns its
cells print and, with special treasure on, by the coin names its special lists
use; a magic column has one kind per noun it prints, whose `tableRef` is that
noun for the magic-item roll. The `noMagic` toggle removes the row's magic cell
before the engine sees it, so none of its dice are thrown; `forceCursed` is not
read and is returned as it came, since `planOpen` applies it.

**Special treasure is off unless asked for.** A coin list's result that counts a
coin (`N <world coin name> <word>`) is coin and joins that coin card; a gem or
jewelry list's band marked `keep` leaves the lot as it was (a list with no
marked band falls back to the result that says one of its own kind, `1 <kind>`); any other result is a `special` truth of its label alone.

**Cards become truths** (`truthsFromCards`). A coin card names the world's coin
by the lang name of its column (`ACKS-TREASURE.hoard.coin.<key>`), found with
`coinTemplate`; its `cv` is that item's `coppervalue` and its weight that
stack's. A world with no such coin gets `coin-missing` and no card for that
coin; no rate is assumed. A gem or jewelry card carries `valueGp` and its
band's type as the label; a band whose value is printed as a throw (a dice
expression alone, or times a figure) is thrown at the deal on the deal's roller
and multiplied, and the audit holds that throw as its own row marked `value`
beside the band's. A value that is neither a figure nor such a throw is
`bad-value` and deals no card. A magic card is a placeholder: pool `magic`, magical,
undetected, no mask, with a `tableRef` (the noun its cell printed, null for a
magic column that prints none) that is not part of a stored truth; the letter
deal rolls it ("Magic cards are rolled", below). Dice are `CONFIG.Dice.randomUniform` through
`rollerFrom`, or a roller the caller passes.

## Where the tables are stored and seen

The deal reads two registry documents, `treasure` (`TREASURE_DOC_ID`) and
`magicItemTables` (`MAGIC_ITEM_DOC_ID`). Both are world data: the importer writes
them into the world setting `acks-extras.importedTables`
(`location/table-store.mjs`; world scope, not drawn in the settings window) at
`PRIORITY.WORLD`, and a Judge's override of one table goes into the same setting
at `PRIORITY.OVERRIDE` (`setOverride`, which asks the permission Foundry asks of a
world-setting write, `SETTINGS_MODIFY`). Each document holds the importer's page
reads (`typeClassicRaw`, `specialCpRaw`, …) beside the tables assembled from them
(`typeClassic`, `special`, …, `importer/treasure-binding.mjs` `PRODUCES`). The deal
reads `getDoc`, which layers per table: an override of a table the deal reads is
what it deals from, and an override of a page read changes nothing the deal reads
(a re-import rereads the world layer and never the override).

They are seen in one place, the Ruledata Browser (`Settings tab → Game Settings →
ACKS II — Extras → Imported Rules Tables → Open Ruledata Browser`), whose
`treasure` and `magicItemTables` groups list the tables the deal reads first and
the page reads under **Page reads**, read-only (docs/location/MODEL.md, the
browser). `expected.mjs` declares the treasure document's tables
(`declareTreasureTables`, at `init`), so a world with nothing imported lists them as
not supplied, and the Judge's Export of one is a blank page to author into. The
pot's rail carries a **Treasure tables** button under Table style, drawn for a seat
that holds `SETTINGS_MODIFY` (`canBrowseTables`), which opens the browser focused on
those two documents (`TREASURE_TABLE_DOCS`) through
`acksExtras.location.openRuledataBrowser`.

## Dealing letters

Source: `deal-logic.mjs` (pure), `deal.mjs` (the Foundry side), and the
staging rail in `pot-sheet.mjs` / `pot.hbs`.

**The staging rail** (Judge, staging only) holds the deal's state, stored on the
pot flag like the toggles, since every card write rewrites the flag and a pick
would reset: `deal.monsters` (`[{actorId, name, count, letter, hoards}]`; a row in
the list is a row dealt, and a row with no letter is kept so it can be shown and
removed, and deals nothing), `deal.hand` (`[{letter, hoards}]`, the by-hand
hoards), `deal.style` (`DEAL_STYLE`: classic, heroic, gritty), `deal.special`
and `deal.metInLair`. Their setters are staging-only and Judge-only (`setDealMonsters`,
`addDealMonster`, `addDealHand`, `stepDealRow`, `removeDealRow`, `setDealOption`,
`setDealMetInLair`), and the window runs the list's writes one after another so a
second press reads what the first wrote.

The rail's first section, **Hoards to deal**, is one list of those rows: a
badge with the treasure type, a title line, a source line (the monster's name
with its token count, or "By hand"), a count stepper (`−`, `×n`, `+`) and a remove
button. A `−` at one hoard removes the row; a monster row is tinted and a
by-hand row plain; a monster row with no letter is disabled with its no-letter
reason and can still be removed. A header counts the hoards the list deals
(`dealLines` length), and the Deal button names the same total. Under the list a
dashed zone takes an Actor dropped from the Actors sidebar or a compendium: a
monster becomes a row, or raises the hoards of the row already standing for it,
and anything else is refused by lang string. A button, "+ Add treasure type",
opens an inline picker with one button per type the imported table of the
pot's style holds (`hoardTypes`, read from the registry; nothing is shipped, and
with nothing imported the button is disabled with the page reference as its
tooltip). A pick adds one by-hand hoard or raises the hoards of that type's row,
and a type already in the list is tinted. Whether the picker is open is window
state, not stored.

**Deal** sends each row's letter once per hoard it asks for, monster rows first
then by-hand rows (`dealLines`), to `dealLettersIntoPot`; a kind's token count
never multiplies its hoards. While the lair warning stands it raises the rail's
callout instead, and the callout's Deal anyway deals with `confirmLair`
answering true. The callout clears on Cancel and on a lair toggle. Refusals and
per-letter errors reach the Judge as lang strings (`dealMessages`). A letter
in another case finds the type table's own key (`hoard-map.mjs`).

**The arms column field** sits under Table style in the rail: a labelled select,
"Arms and armor column", whose label is the module's own and never the imported
grid heading. It lists "(none)" first, then one option per setting column of the
imported arms grids (`armsColumns`: a column the import named, with rows under it
in some grid), each labelled as the import read it, the Judge's own text. The pot's
own `deal.armsSetting` is the selected option; a stored key the import no longer
has reads as "(none)" and is left on the flag. A change is written by the rail's
one press-safe change writer (`setDealOption(pile, "armsSetting", key)`, which also
keeps the Judge's next-pot default), and a new pot opens with that default. With
no arms grid imported the select is disabled and holds "(none)" alone; deal still
works. The select's tooltip, on its wrapper since a disabled control takes no
pointer, names the selected column and the page the import recorded for the
settings (the grids' own pages the import joined, else the reference the module
ships; the document's whole span is no page for them), and with none picked or
nothing imported is the page alone. The hint says what the field does. A Player's
window never gets the panel, so it never gets the field.

**The Judge's card shows the arm's type.** An undetected arm that was typed keeps
the type as the grid printed it, `apparent.type`, beside its figures (absent where
none was rolled, as for a row linked by name). Its Judge-only line reads
"Undetected · rolled: <type>". Its band's tooltip, the one every card has, then
adds the parts after it ("<type> <base> gp (its imported item) + masterwork <cost>
gp (masterwork's page) · the page that prints the deal") with the world's figures, only where `rankWorth` reached them
(`armsParts`: a stated worth, a mask's cost or an apparent value outranks them, and
then the tooltip lists none). `cardView` builds both for a Judge alone: a Player's
view carries a blank type and no parts, and the window is handed neither.

**Three entries open it staged.** The token-controls button and the macros
compendium's Deal Treasure macro both call `newDealPot()`:
with monster tokens selected the pot opens with their rows, one hoard each;
with none it opens with an empty list. A monster sheet's Ecology tab shows a
Judge-only Deal beside the Treasure type (disabled with no letter, live on a
locked sheet too), which opens a pot staged with that one monster. Nothing is
rolled until Deal. Monsters reach treasure only through
`acksExtras.treasure.newDealPot`, so the monster feature imports nothing from
treasure.

`dealLettersIntoPot(pile, {letters, style, special, confirmLair})` deals each
letter once, in order, through `dealHoard` with the pot's deal toggles, and
stages every truth in one `addTruths` call. It refuses a player
(`notAllowed`), an open pot (`phase`) and a list with no letter (`empty`).

**The rail's choices are one partial.** Table style, Arms and armor column,
Special treasure and Met in their lair, with the Treasure tables button, are
`templates/treasure/deal-options.hbs` (loaded at `init`, `DEAL_OPTIONS_TEMPLATE`),
whose context is `deal-logic.mjs` `dealOptionsView({deal, styleKeys, styleCite,
arms, loc, canBrowse, locked, reason})`. It answers `{styles: [{key, label,
pressed, tip, off}], arms: {off, options, tip}, special, lair, lairTip,
tablesButton: {label, tip}|null, locked, reason: {text, tip}|null}`, and the rail
spreads it into its `deal` context and hands the partial `deal`. The controls carry
`data-action` (`dealStyle`, `dealSpecial`, `dealLair`, `dealTables`) and
`data-deal-arms`; the caller binds them. `locked` disables every control and
`reason` is a visible line under them, its tooltip on a wrapper; the rail sets
neither. Ids read `@root.partId`, so a caller outside a window part puts `partId`
in its root context.

**The lair warning reads one stored toggle.** `pot.deal.metInLair` is the
Judge's "Met in their lair" state, set in staging with `setDealMetInLair`
(Judge-only, staging-only, default false). With it off, `lairWarning` names the
distinct letters being dealt and the deal awaits `confirmLair(warning)`: only
`true` deals, anything else refuses `lairDeclined`, and a caller that supplies
no `confirmLair` refuses `lairUnconfirmed`, so no letter is dealt unwarned.
With it on, nothing is asked. Nothing infers the state from the scene or the
sheet.

**Selected tokens group by kind.** `selectedMonsterGroups()` reads
`canvas.tokens.controlled`, monster actors only; a kind is the token's base actor
(`TokenDocument#actorId`), so linked and unlinked tokens of one actor make one
row `{actorId, name, count, letter}`. The letter is read from the token's own
actor (`system.details.treasure.type`), the first one a group carries; a kind
with none is listed with `letter: null`. A row deals one hoard of its letter,
whatever its `count`; two kinds with one letter deal it twice.

## Magic cards are rolled

Source: `magic-deal-logic.mjs` (pure), bound in `deal.mjs` `rollMagicCards`,
called from `runLetterDeal`'s `rollMagic` seam once per letter, after the hoard
is dealt and before any truth is staged. The pass has no table of nouns,
captions or list ids: everything it matches arrives from the import.

- **Noun to start.** Each magic placeholder's `tableRef` is matched against the
  captions of the lists a roll may begin at for the deal's style (`starts()` of
  the magic-items API: the category lists for classic, the rarity lists for
  heroic and gritty), and against each list's own key in the imported tables, by
  `lib/vocab.mjs` `creatureKeys`, so a plural noun meets a singular caption, a
  caption's name forms are read, and a noun printed without a word every caption
  of its group carries still meets its list. Keys match whole, so a name inside a
  sibling's longer name names only its own list. The one list it names is the
  roll's `from`. A noun that names no list, two lists, or none (a magic column
  that prints no noun) does not roll, and nor does a compound noun (a comma, a
  semicolon or a parenthetical: a choice among lists, or one of each of a list)
  or a style with no list imported. One shape begins at the type list instead:
  a clause printed noun-first (`<noun> <count>`, where every clause that names a
  category prints its count first) is the cell's generic term. `parseCell` marks
  it `nounFirst`, its magic kind and placeholder carry `typeList`, and in the
  classic style such a placeholder that names no list rolls from the imported
  type list (`classicType`), which picks the category. Any other noun that names
  no list never falls back to the type list, and the heroic and gritty styles
  have no type list.
- **One roll per card**, through the `magic-item-roll` contract
  (`docs/lib/API.md`; treasure imports nothing of `magic-items`), on core's dice
  unless `dealLettersIntoPot` is given a `roller`.
- **The result is the card.** An item that links to a document is that
  document's truths as a dropped item stores them (`pot.mjs` `truthsFromItem`).
  Its magic part (the document's own truth, and any delivered good its data
  marks magic) is made a dealt find (`unknownTruth`): pool `magic`, magical,
  undetected, unidentified, the snapshot marked `markets.magic` with its own
  `markets.identified` and `curseKnown` cleared and `detected` set false, so a
  claim creates an item that knows no more than the card does. A bundle's other
  goods and its coin stay as dealt. An item with no document is a magic
  placeholder named for the item.
- **A find wears what it passes for** (`passesFor`), as every undetected magic
  card is ranked and drawn: the document's own disguise where it carries one,
  else the placeholder it replaced, by name. The table never reads the rolled
  name. It ranks by its disguise's cost, else by the apparent value its
  snapshot carries, else at nothing, as a named placeholder always does
  (`rankWorth`). Force cursed and No magic
  read the card like any other magic card: No magic strikes it, Force cursed
  marks it where it holds a snapshot.
- **A refusal keeps the placeholder.** The roll's own refusal (`not-imported`,
  `rarity-required`, a walk error), an item the chain did not reach (`flag` set,
  no name), a roll or resolver that throws, a missing contract or list set, and
  the no-match cases each leave the card as dealt and add one error
  `{code: "magic-not-rolled", reason, noun}`; `dealMessages` says so once per
  letter. No name or figure is invented.
- **Audit.** A letter's entry in `runLetterDeal`'s `dealt` carries `audit`: the
  hoard's own throw rows and, per magic roll, one row per die in the hoard's
  shape (`where` `<letter>.magic`, `expr`, `sides`, `min`, `max`, `total`,
  `cite`) with `magic: true`, `start`, `list`, `caption`, `inner` for a tail
  roll, and the item's name on the last row. Nothing posts these rows as a chat
  card; the open-time whisper is the toggles' (`planOpen`).

## The scene's haul: lots with a found mark

A scene (`scripts/scene-search/`) deals its haul into a pot when it opens, and
each lot carries two keys in its truth (`normalizeTruth`): `lot`, the key the
entry that hides it lists under a layer's `yields.lots` (`<thing>/<n>`), and
`found`, which a deal from a scene writes `false`. **A truth that states no
mark is found**, so a pot made any other way shows everything it holds.

- `dealSceneHaul` (`scene-search/haul.mjs`) makes a pot, deals each source's
  letters through `runLetterDeal` and the hoard generator, stages every lot
  unfound in one call, and opens the pot with no doorway card. Bands are
  ranked once, at that opening, over every lot, so they are set before anyone
  acts and finding a lot never moves another's band. A refusal, a declined
  lair warning, a deal that makes nothing or an opening that strikes every
  lot deletes the pot it made. The lair warning is asked once for the whole
  haul. The pot's `origin` is `{kind: "scene", sceneId, placeUuid}`.
- `planFound(view, keys)` / `markLotsFound(pile, keys)` mark the lots carrying
  those keys; `markSceneFound(pile, outcome)` takes a `scene:found` answer's
  lots and nothing from any other answer, then takes the goods of the lots it
  turned found off their bodies ("Search the fallen"). Judge client only.
- **What a seat is shown** is `seatCards(view, {isGM})`: the Judge's every
  card, a player's the found ones. The window's cards, header count ("You found
  {n} items"), the haul's total, the doorway's count and pips, Quick grab's
  offer and the closing record all read it, and `planFlip` and `planClaim`
  refuse an unfound lot (`notInPot`, whoever asks). The Judge's tile for an
  unfound lot is dashed and says it is the Judge's alone, and its header
  tooltip adds how many are not found yet.
- This is a projection. Foundry gates no read: every seat can read every
  Card's flag, so the mark governs what the table is shown and may act on,
  never what the data holds.
- A lot never found is neither filed nor recorded when the pot closes.
