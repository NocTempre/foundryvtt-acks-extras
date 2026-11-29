# Vehicles — rulings

Append-only. A superseded entry stays, marked.

## 2026-08-14 — One sub-type, namespaced, rather than waiting for core

Core's [#154](https://github.com/AutarchLLC/foundryvtt-acks-core/issues/154)
asks for vehicle sheets and has been open and untouched since 2026-04. Shipping
`acks-extras.vehicle` NAMESPACED means core can still claim a bare `vehicle`
without a name fight; if it does, this becomes a migration rather than a
collision. Rejected: waiting (the feature is wanted now) and a bare `vehicle`
(takes a name that is not this module's to take).

## 2026-08-14 — Land and sea are one sub-type, not two

`system.kind` distinguishes them. Rejected: separate sub-types, which would
duplicate cargo, attachment, and the whole capacity path to express a
difference that is really about which fields are meaningful — and which the
bucket derivation already answers per vehicle.

## 2026-08-15 — What a hull weighs is a fraction of what hit it

RR ch. 7 scales damage by ATTACKER rather than by armour: a man-sized creature
cannot hurt a vessel at all, and a boarding party hacking at the deck is not
damaging the ship. Implemented as a share table keyed on attacker class rather
than as a damage-reduction number, because the rule is a multiplier and the
zero case must be a real zero — a reduction would let a big enough swing
through.

## 2026-08-15 — Crew loss and hull damage do not stack

The rule is explicit that the two speed penalties are not cumulative: whichever
is worse governs. `speedFactor()` therefore returns `min(crew, hull)` and NAMES
which one is in force, so a Judge does not patch a hull to fix a speed the
missing rowers were costing all along. `voyageDay()` divides the crew fraction
back out before applying it, because `seaSpeeds()` has already scaled by it and
applying it twice would square it.

## 2026-08-15 — A vessel's day and a party's are kept apart

Kept in separate modules that agree only on the HOUR (RR ch. 6, RR ch. 7). A
single "miles per day" field shared between them silently understates a ship,
and the round-the-clock rule makes it worse: sailing through the night lengthens
the day without changing the speed. `compareToMarch()` exists so a caller that wants
both has one honest way to get them.

## 2026-08-15 — Buckets are derived per vehicle, never assumed per family

**Superseded in part (2026-09-30, "One hold, and a vessel's passengers are
in it"):** a vessel carries her passengers as cargo too.

The owner's pitch was that a wagon pools cargo with passengers. RAW is richer
and the model follows RAW: the pooling is real, but the exchange rate is
PRINTED PER VEHICLE and is not linear (a small palanquin's first berth is 15
stone, its second 17½), and taking the second passenger can cost speed. So the
rate is read from the vehicle rather than fixed at the vessel's fifty-stone
berth, and non-linear vehicles express themselves through the existing speed
tiers rather than through a new mechanism.

The same section of RR ch. 4 gives ONE column three meanings — "the driver,
driver and warriors (for chariots), or the passengers (for howdahs)" — so the
complement carries what it MEANS. A sheet labelling all three "Crew" is wrong
on two vehicles in three.

## 2026-08-28 — The team has two halves: abstract rows, real attachments

The row model conflated two things: "2 heavy horses" a Judge states without
minting documents, and a REAL ox dragged into the traces (a row with a uuid).
Meanwhile the draft bucket read the attachment layer's `draft` role, which
nothing ever wrote — so it was always empty, and the two stores could not
agree. Ruled: a row without a uuid is the ABSTRACT complement and stays; a
real animal in harness is a `draft` ATTACHMENT on the animal itself, carrying
its corrected `kind`, and no row at all. `draftPullOf` (occupants.mjs) sums
both halves and is STATED to the arithmetic (`landSpeed(…, {pull})`), which
keeps `vehicle-speed.mjs` document-free. Rows still holding a uuid are
honoured on read and converted lazily on an owner's next sheet render —
except rows marked not-pulling, which stay rows: an attachment has no idle
state yet, and a lame horse must not silently resume pulling by being
converted. The storage ruling itself — attachment as the single carry model,
the mount facade, the forest guard, the cached index — is
`docs/lib/DECISIONS.md` (2026-08-28).

Rejected: attachments-only (the printed table does not ask a Judge to mint
four horse actors to say "wagon, four horses"); rows-only (a real animal's
own sheet is the truth of what it is, and a roster row is a second copy that
drifts).

## 2026-08-28 — Stations: typed counts are the unnamed complement; named add

The seat-by-seat panel needed one counting rule or three: `crew.roles[].aboard`
already meant "hands aboard", `cargo.passengers` meant "unnamed passengers",
and the team's rows meant "animals nobody minted documents for". Ruled: every
typed count is the UNNAMED complement and named attachments ADD to it — the
pattern the passengers bucket already had, extended to crew and team. The
crew table therefore loses its Aboard column (the stations panel's stepper
writes the same field), because two inputs writing one field from one form is
a submission corrupting itself. Named crew reach the speed arithmetic as
EFFECTIVE rows (`effectiveCrewRoles`, stated to `seaSpeeds`/`speedFactor`/
`voyageDay` the way the team's pull is stated to `landSpeed`), with officers
counting as sailors toward the complement per RR ch. 7. Rejected: named crew
as display-only (a named rower who does not row is decoration, and the sheet
would show a full bench on a becalmed galley); deriving the typed fields from
the named crew (the abstract crew is the common case forever — the typed
statement stays authoritative, and what the named would justify is shown
BESIDE it with provenance).

## 2026-08-28 — Station cells are chips, not follower cards

**Badge superseded (2026-09-30, "An unproficient hand is weighed, and the
badge says why without a number").**

The plan said follower cards; the card is the printed quarter-page — ability
grid, attack line — and a galley seats dozens. A bench of cards is a page of
scrolling, which is the opposite of "at a glance". Ruled: occupants render as
compact chips (portrait, name, sub-line, the half-hand badge), one shared
partial for the vehicle sheet and the formation window, with the full card
one click away on the actor itself. Cost: the chip shows less; the half-hand
badge and the group's effective count carry the part the seat actually needs.

## 2026-08-28 — The drop dialog asks; a seat drop does not

Silent target-routing (hold = passenger, anywhere else = the traces) made a
dropped character a draft horse, and the guide had promised a choice the code
never offered. Ruled: an actor drop opens a routing dialog whose options ARE
the derived station groups, each stating its cost before anything is written
— and a drop on a SPECIFIC seat attaches directly, because the gesture
already said everything the dialog would ask. Another vehicle offers only
cargo (lashed on), and the chain guard's refusal is surfaced, not swallowed.

## 2026-08-28 — Path B: the ground and the wind leave the code

The terrain multipliers, the road factors and the wind bands had shipped as
frozen literals in `vehicle-speed.mjs` since 4.4.0 — printed values a
reviewer had accepted while they were internal arithmetic. The travel mode
turns them into USER-FACING PICKERS, which is where the program plan (owner-
approved 2026-08-27) drew the line: they move behind `lib/tables.mjs`
registered tables (`travel`: `terrainMultipliers`, `roads`; `voyages`:
`windStrength`, `tacking`), declared via `expectTables`, fed by acks-importer
recipes from the reader's own book. Code keeps the STRUCTURE: the terrain
key list and its wheel gates, the road-kind vocabulary, the wind band
identities and the rules keyed to identity (no tacking in strong wind except
a master mariner; a gale may drift her).

**Cost, accepted:** a world with nothing imported computes every ground and
wind factor as ×1 and says so — one `tablesMissing` reason line on the sheet
and the journey readout — a visible degradation consistent with the
"no book values, no fallback samples" ruling. **The tests split with the
values:** the committed suite pins the mechanics against invented registered
docs; the printed products — bands, ground arithmetic, the 3-Rower galley
row — moved to the machine-local `tools/rules-tests/` per run-tests' own
doctrine, which also retires the standing question of a printed row living
in a committed fixture. **Still literal, on purpose, until the Phase-7 sea
sweep:** the crew-condition fractions, the stowed-mast 30', the navigation
targets — none of them is a picker yet, and each is noted on the ROADMAP.

## 2026-08-28 — Weights are true; the printed rate prices the unnamed head

Verified against the printed page (RR p. 316, Sea Vessels §Cargo): crew
weight never counts against cargo; a passenger is carried as cargo at a
printed per-head rate; a below-deck marine occupies that same rate as cargo
SPACE; and the marines' weapons and armour are weighed for real (the
section's worked example multiplies real gear stone by headcount). The
owner ruled the model: **the printed per-head rate is the airline
passenger — an unnamed head, belongings included; a specific actor charges
its specific weight** (body, or bodies for a stack, plus what it actually
carries), never the rate, never a floor of it. This supersedes the shipped
`max(rate, true)` reading (4.4.0–4.28), which matched neither sentence.
Alongside it, the marines rule ships structurally: a NON-MOTIVE crew role's
gear is freight (`cargoGear` on the occupant, charged by the buckets); motive
crew and officers ride entirely free. **Stacks count every body they stand
for** — `bodyCount` threads through weights (`lib/capacity.mjs borneBy6`),
station counters, the effective crew, and draft pull, so twenty mercs as one
group actor are twenty hands, twenty bodies of mass, and one shared kit.

Rejected: rate-plus-true-gear (reads the 50 st as pure space; the owner's
airline reading folds belongings into the printed rate instead); keeping the
floor (never printed anywhere). Cost: a light traveller charges less than
the book's flat rate — the owner's table, the owner's margin. A stack's
qualification badge reads the GROUP actor's own ability items, so a hired
sailor gang earns its tick by carrying a Seafaring ability on the stack.

## 2026-08-28 — crew.means is schema, not a phantom read

`complementMeans()` had read `crew.means` since the buckets shipped, and the
schema never declared it — so the ruling above it (one column, three
meanings) could not actually be expressed, and every vehicle fell to its kind
default. The field is now a blank-allowed choice of the four readings, and
the sheet offers it with the effective default named in the blank option, so
an unlabelled howdah still reads as what it is: wrong loudly, correctable in
one select.

## 2026-08-28 — The sea's numbers come off the page too (Path B completes)

The vessels feature shipped (4.2.x) before the Path-B ruling, so
navigation.mjs, vessel-damage.mjs and berths.mjs carried printed values in
code: navigation targets and art bonuses, the hazard throw and every
hazard's dice and rates, the hull damage shares with the spell footprint
divisor, the sinking die, the repair gang and its at-sea fraction, the
voyage/combat rounding grains, and the 50-stone berth. All of it now reads
from the imported `voyages` document (eight tables beside the wind and
tacking rows the travel migration already declared), and each consumer
degrades by SAYING what it cannot price: a null target with a
tablesMissing part, a null damage share (an unanswerable is not a zero — a
ballista must never silently deal nothing OR everything), an unpriced
repair plan, an unpriced sinking line on the sheet. Two ends of the damage
scale stay structural on purpose: a man-sized attacker deals NOTHING and
the biggest things deal EVERYTHING — the zero and the whole are the rule's
own shape, not figures.

The machine-local rules test now registers the printed document the way an
import would and asserts through the public surface, so the committed
suite holds only invented figures. `BERTH_STONE` (an exported printed
constant) is REMOVED, not aliased — a leak does not get a compatibility
shim; `berthStone()` reads the registry, a vessel's own typed
`passengerStone` still answers first, and crewCargoTrade carries `missing`
when nothing prices the swap. Deferred with eyes open: voyage.mjs's clock
constants (the twelve-hour sailing day against the eight-hour march) await
the movement-scales pass that owns that family of figures.

## 2026-08-28 — Seamanship surfaces: derived trade, prefilled dialogs, a flag for the clock

Four ROADMAP debts close in one shape. **The crew-for-cargo trade is
DERIVED, not switched**: hands short of the complement (named crew standing
in for typed hands) free their berths automatically, because the room
physically exists whenever the hands do not — a `tradedAshore` field was
rejected as second state that could disagree with the aboard counts it
shadows. **The navigation and hazard dialogs prefill from the people
actually aboard** (the arts from occupants' abilities, the master mariner
from the best Seafaring at the helm) and stay overridable — the dialog is a
helper, the Judge is the authority; both whisper one card in the
door-helper shape, and a failed hazard throw states the hazard's imported
effects rather than applying them (the Judge applies damage, because the
target may be a token, a fixture, or nothing yet). **The sinking clock is a
flag** (`sinking {rounds, rolled}`) ticked by hand from the sheet — combat
integration can automate the tick later without changing the record. A
stale flag on a refloated hull is ignored by display (keyed on `isSinking`)
rather than auto-cleared in render, which would be a write inside a
prepare. **The unnamed gear rate is per-role typed data** (`gearStone`),
never a shipped constant — RR p. 316's worked example prices a contingent,
and that price belongs to the reader's book.


## 2026-08-28 — Draft equivalents import; mounts arrive flagged

An audit of the mount path (prompted by review) found the last printed values
still shipping in this feature and a data path that was never filled.

**`DRAFT_EQUIVALENTS` was a printed table in code** — ox 1, mule ½, medium
horse ½ are RR ch. 4's stated substitutions, and shipping them is the thing
Path B exists to stop. Split: `DRAFT_KINDS` keeps the structural key list, and
the rates read from the `travel` document's `draftEquivalents`. The heavy
horse's own value STAYS at one and needs no import, because the team is
counted in heavy-horse equivalents — the unit's value is the unit's
definition, not a figure off a page. Everything else is unpriced until
imported: an unpriced animal contributes nothing and the sheet NAMES it, which
is the honest reading of "we do not know", where counting it as zero silently
and counting it as one dishonestly are both wrong. The `donkey: 0.5` the code
carried is in no substitution sentence at all — it was invented, and is now
simply an unpriced kind like any other.

**Mounts imported unflagged.** Animal entries carry name and description only,
so every imported creature arrived `training: "untrained"` and
`mountable: false`, and the overlay compensated with English-name guessing.
The book states the role in the NAME it prints — "Horse, Heavy War", "Mule,
Draft", "Camel, Riding" — and those qualifiers are exactly the keys
`ANIMAL_TRAINING` already enumerates, so acks-importer now reads training from
the printed name (`trainingFromName`) and mountability from the species having
a riding form in that same book (`mountableSpecies`). A field the book supplies
directly still wins. Training and mountability are kept as SEPARATE questions
on purpose: a war dog is trained for war and is not a mount, and a species
sold in a riding form is rideable in every form it is sold in.

The name-form fallbacks that remain — `guessDraftKind`, `looksWarTrained`'s
name read, `hasMilitarySaddle` — are documented as fallbacks rather than
sources, and each yields to stated data. They are the same class of glue as
`lib/vocab.mjs`'s name-form rules, which the family already treats as
structure.


## 2026-08-28 — A mount's capacity has one store

Building the animal panel surfaced the real "mounts capacity" defect. The
`acks-extras.animal` sub-type declares `capacity6` / `unencumbered6`, and
NOTHING reads them: `lib/capacity.mjs`'s `capacity6()` — the primitive every
carrier in the family asks — reads `flags[MODULE_ID].extras.load`, the pair
the Full Monster Sheet already edits. The sub-type's fields are dead, and the
first draft of both halves of this change wrote to them: the importer would
have filled them from each animal's printed description and the panel would
have edited them, leaving a mount that LOOKED provisioned while every
consumer still saw an unstated capacity. Caught by shooting the release
snapshot and seeing the sheet's own Normal/Max Load fields sitting empty
below a panel that claimed the beast carried sixty stone.

Ruling: **one live store.** The importer writes
`flags["acks-extras"].extras.load` in printed stone, and no surface offers a
second pair of inputs, because two controls for one fact can disagree on
screen (the same reasoning that removed the class-training effect
row in favour of its pill strip). The sub-type's fields stay in the schema —
removing them is a migration for no gain — documented as legacy that nothing
reads or writes.

The surface therefore edits exactly what has no other home: **training** and
**mountability**. Both are separate questions from each other and from load.
(Where that surface lives was re-ruled the same day —
`docs/monsters/DECISIONS.md`.)

## 2026-09-30 — One hold, and a vessel's passengers are in it

Four consumers summed four different loads. The sheet's bar counted freight,
lashed cargo, marines' gear and passengers; boarding's room check left out
the lashed cargo and the gear; the party's pace priced a wagon's speed tier
on its inventory alone; and `fillBuckets` berthed a vessel's passengers apart
from her hold (the 2026-08-15 ruling) although the 2026-08-28 "Weights are
true" entry had verified against the page that a passenger rides as cargo at
the per-head rate. The evidence was already in this file; the pooling
function never followed it.

Ruled: `hold.mjs` answers for all of them (MODEL.md, The hold), and a
passenger draws on the hold on every vehicle. `fillBuckets` keeps the bucket
membership and now agrees on the pool; `poolsPassengersWithCargo` answers
true everywhere but stays a function, because it is published on the API.
The land speed tier is chosen on the whole load, riders included — which is
what the printed tiers price. The vehicle's own passenger rate became an
optional field (blank defers to the imported berth), so a Judge can state a
palanquin's without the berth being wrong for a ship.

Rejected: leaving each consumer its own sum (they disagreed on screen the
moment anyone boarded); making the pool a per-vehicle switch (both chapters
charge a passenger against cargo, so the switch would only ever be wrong).

## 2026-09-30 — An unproficient hand is weighed, and the badge says why without a number

Since the stations shipped, the station chip's badge had stated the printed
rate in its lang string, while `effectiveCrewRoles` counted every named body
whole: the sheet stated a rule the speed never applied, and shipped a page
value to do it. Ruled: the weighing is real, and the rate arrives like every
other sea figure — a `voyagesProse` capture (RR p. 315, the crew an
unproficient character counts MISSING), assembled into the `voyages`
document's `crew` table and read by stations.mjs `unproficientHand` for both
the speed derivation and the group's stated effective strength. Unimported,
every body counts whole and the group says its hands are unweighed; the
badge names the missing proficiency, never a number. `effectiveCrewRoles`
hands on `aboard` (what the benches are worth) and `heads` (bodies, for a
repair gang or a berth), because a landsman rows badly but still sleeps
somewhere. Rejected: removing the badge's claim and leaving the arithmetic
whole (the rule exists, RR ch. 7, and a bench of landsmen is not a crew); a
module constant for the rate (a page value in shipped code, which the IP
doctrine forbids however small).

## 2026-09-30 — A vehicle deploys as a place by composition, and strikes by its own record

"Deploying" a wagon or a ship as a location was asked for. Ruled: deploying
composes what the place layer already has — the storage provider flag, the
place tree's parent, and a map marker that is the vehicle's own linked token
— and writes one record naming what it did (`tokenUuid` of a marker it
created, `madeProvider`, `priorParent`). Striking reverses exactly that: a
marker the Judge placed by hand stays, a vehicle that was a provider before
stays one, and one with goods kept aboard stays a provider whoever turned it
on. The parent defaults to where the party carrying the vehicle stands, and
a location there outranks the deployed vehicle as the party's place — the
wagon is where their goods are, the town is where they are. Being carried
by a place counts as being at it, deployed or not.

Rejected: minting a location per deployment (a second document to keep in
step with the vehicle, orphaned the moment either is deleted — the wagon IS
the place); changing the vehicle's type (loses its sheet and its speed); an
unlinked marker (reach matches by base actor id either way, but a linked
token makes the marker's actor the vehicle itself, so the map and the Place
tab never need syncing). A player's seat cannot create or delete tokens, so
the marker goes through the GM relay, which authorizes the attested sender
against the vehicle and never trusts the payload.

## 2026-09-30 — Freight leaves a vehicle as a move, not a copy

**Amended 2026-10-01** by "Coin crosses a hold by the rule every sheet
keeps", at the foot of this file. Freight is still moved; coin is moved by
the receiving sheet's rule.

Core's cross-actor item drop creates a copy and leaves the original, which on
a wagon doubles the load and on a market hold duplicates merchandise. Ruled:
an item dragged out of a vehicle onto another actor's sheet is handed over
(`handOver`, which drops attribution and requires the seat to own both ends),
and a drop onto the vehicle sheet from another actor moves too. A location
target is excluded: its own drop stores goods under whose they are, and
pre-empting it left embedded items its Storage view could not list.

## 2026-09-30 — The sheet is tabbed; hints say what the field does

The window had grown into one column of nine fieldsets with the hold, the
hull and the conditions below the fold. Ruled: five tabs under a pinned
header (MODEL.md, The sheet), each tab its own part-root scroller because
fields submit on change. The header carries the states that matter on any
tab — deployed, sinking, over capacity, short-handed — so a Judge on the
Details tab still sees the ship is going down. A vessel's printed oar, sail
and voyage speeds gained inputs there: the schema has held them since the
vessels shipped, but only an import could fill them, so a ship made by hand
had no speed at all.

The same pass rewrote eight hints that stated printed values (the stowed
mast's cost, the hunger fractions, the draft substitutions, the road
multiplier Driving earns, the Seafaring ranks, the voyage and march day
lengths, the pairing of the load tiers, the crew-shortfall arithmetic) to say
what the field does, with the reference kept; the arithmetic they described
still runs, where the table or the constant (ROADMAP) says.

## 2026-10-01 — Coin crosses a hold by the rule every sheet keeps

Amends "2026-09-30 — Freight leaves a vehicle as a move, not a copy" for coin
alone.

**The new evidence, which that ruling did not have.** Walked live on
2026-10-01: a coin from a compendium dropped on a hold twice made two rows,
each at the shelf's count; and coin dragged from a hold onto an
organisation's sheet was handed to an actor whose sheet lists no goods, where
nothing showed it again.

**Ruled.** Coin is left out of this feature's drag-out hook and goes through
the lib's `landCoin` on the vehicle sheet's own drop (docs/lib/DECISIONS.md,
"Currency is one stack with one count, weighed by how many make a stone
(2026-10-01)"). It is still moved, never copied; it joins the row of its
kind; and a sheet that lists no goods refuses it with the hold keeping it.

**Rejected:** a coin rule of this feature's own, which would be a second
statement of what a drop does.

*Cost:* other freight dragged onto a sheet that lists no goods is still
handed over by this hook (docs/lib/ROADMAP.md, "What coin does not do yet").

## 2026-10-01 — Freight is refused on a sheet that lists no goods

Amends "2026-10-01 — Coin crosses a hold by the rule every sheet keeps",
ruled the same day: its cost line no longer holds.

**The new evidence, which that ruling did not have.** The owner's instruction
of the same day to close the open coin and freight items the lib roadmap
listed, of which that cost line was one: "Roll in any open issues/features to
money items specifically that are on the roadmap."

**Ruled.** The drag-out hook asks the lib's `listsGoods` of its target before
it hands anything over. A vehicle takes freight, and so does an actor whose
sheet lists what it carries. Any other target is refused with the warning
coin already gets there, and the hook returns false, so the item is neither
moved nor copied and the hold keeps it. `listsGoods` is the one predicate the
coin guard and this hook both read (`lib/bundles.mjs`), and `refuseGoods` the
one wording. A unit's sheet and a party's bind their own drop, so the hook
never sees them; each refuses there in the same words (docs/lib/DECISIONS.md,
"Coin is kept in stores, and a holder states their order (2026-10-01)").

**Rejected:** a list of refused actor types kept by this feature, which would
be a second statement of which sheets list goods.

*Cost:* an organisation that was handed freight before 10.1.0 still holds it
where nothing lists it, and no check reports it (docs/lib/ROADMAP.md, "What
the repair tool only reports").
