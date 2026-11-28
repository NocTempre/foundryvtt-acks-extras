# Henchmen — Data Model & Integration Contract

How this feature stores data, how proficiencies/powers plug in, and how other
features extend it. Companion to the local rules extract
(the henchmen entry on the local rules shelf, kept outside the repo).

## 1. Design rules

- **Never write the core system's schema** outside `scripts/acks-adapter.mjs`.
  Sanctioned writes: `system.retainer.*` fields, and roster changes via the
  system's own `addHenchman`/`delHenchman`. Coin is not among them: the
  adapter's `getGold`/`spendGold`/`grantGold` are callers of the lib's money
  surface (docs/lib/MODEL.md, "Currency") and write no coin row themselves.
- **Reuse the core hireling plumbing**: hired candidates become real `character`
  actors with `system.retainer.{enabled, loyalty, wage, managerid, category,
  quantity}` set and are pushed into the employer's `system.henchmenList` by
  core `addHenchman` — the stock Hirelings tab keeps working.
- **What kind of hireling an actor is** — henchman, mercenary or specialist —
  is that `retainer.category`: the sheet shows it and core's Hirelings tab
  sorts by it. A hire keeps it and writes the record's `terms.wageBasis` to
  match. Only a henchman's missing wage falls back to the ladder (§4c), and
  only a henchman takes a share of experience (`formation/xp-shares.mjs`).
- **A monster or animal henchman's experience is a flag.** The system keeps no
  experience for a `monster` (its `details.xp` is what the creature is worth
  defeated), so Deal XP credits the share through `lib/experience.mjs`
  `creditExperience`, which adds it to `flags["acks-extras"].experience`, a
  tally per source (`{bySource: {deal: n}}`); a character is credited through
  the system's own `getExperience`. The Service panel
  (`service-view.mjs` `experienceView`) shows the total in the Terms group of a
  non-character hireling, its tooltip naming each source, and nothing else: no
  imported table gives a monster's advancement thresholds, so no readiness is
  read or shown, and nothing here advances the creature. The flag is the
  creature's own and survives a re-hire, which rewrites the record only.
- Module-owned data lives in **module flags** (hirelings) or a **module actor
  sub-type** (locations). Rules math is pure (`scripts/henchmen/rules/`), fed by
  table documents read through `acksExtras.lib.tables`. **No table ships**: a
  world gets its numbers by importing them from the GM's own book through
  the importer feature, and the feature shows a stub plus an import pointer until it
  has them.

## 2. The `acks-extras.location` actor sub-type

One actor per settlement (see `scripts/data/location-data.mjs`):

| Field | Meaning |
|---|---|
| `marketClassOverride` / `urbanFamilies` / `domainUuid` | Market-class derivation inputs: override → urban-families bracket (RR 352, the imported settlement table) → unknown (`null`, no default). Derived getter: `system.marketClass`. A market whose class is unknown posts, rolls and charges nothing: see "A market whose class is not known". |
| `classRarityTableId` | Which JJ class-rarity variant applies (`default`, or setting-specific additions). |
| `rarityOverrides[]` | `{classKey, rarity}` — the Judge's word on a class's rarity in THIS market, consulted before the variant on every directed search (`overrideRarity`). |
| `blockedClasses[]` | Class keys THIS market never offers (`classBlocked`). Every class draw here passes them to `rollClassFromDistribution`, which draws again on one and ends on `special` after `BLOCKED_CLASS_DRAWS` draws; `rollMonthlyPool` refuses a search directed at one `class-blocked`. A GM-placed candidate's named class is placed. |
| `desertRealm`, `compositeVariant` | Camel-troop gate; composite-vs-longbow either/or (RR 164). |
| `postings[]` | One per paid search spec: monthly pool (`totalAvailable`), 3-week `arrivalPlan`, `feesPaid[]`, `monthStartTime`, `status`, `network` (searched with the employer's mercantile network). |
| `candidates[]` | Plain records (NOT actors): identity (its `age` is the imported `people.ageByClass` minimum for the class's column plus a small variance of the module's own, and null without that table or that column's figure; the location sheet's Age cell is then blank), rolled attributes/class/level (feature 4 — recorded, not generated), wage, `availableFromTime`, `status`, `refusals[]`, `networkFor` (only that employer's network reaches them). |
| `networkRolls[]` | One employer's roll of a segment at their network's class, once per market month: `{employerUuid, segment, monthStartTime, marketClass, total, detail}`. Cleared at the month roll. |
| `slander[]` | Refuse-and-slander registry — the per-town slander count (RR 162). |
| `searchLedger[]` | Fee history. |

**Extension point**: future domain-family modules (structures/strongholds…)
attach their own data to the same location actor under their own flag
namespace (`actor.flags["<their-module>"]`) — this schema stays minimal.

**Slander** is a structured **subject**, not a single-scope flag:
`{scope: "all"|"party"|"character", uuid}` held once per entry on the
location, so a party-scoped slur and a character-scoped slur against one of
its members are two distinct entries rather than one double-tallying the
other. `slanderCountFor({employerUuid, characterUuid})` matches each entry
against at most one branch (`scope==="all"`, or `uuid` equal to the
employer/party, or equal to the character) and sums in a single pass.
Refuse-and-slander (`recruit-dialog.mjs`) writes `{scope:"party", uuid:
employer.uuid}`; the location sheet's ledger adds and edits arbitrary rows,
default `{scope:"all"}`. The read side — "where am I slandered" — is
`acksHenchmen.slanderedAt({employerUuid, characterUuid})`, a scan over
location actors, not a second store.

**Henchman levels.** The levels a market stocks are the ones the imported
`availability.henchmanAvailability` rows list (`rules/availability.mjs >
henchmanLevels`), lowest first, a row the import could not read left out:
the month roll's henchman segments (`allSegmentSpecs`), the segments a
general henchman posting reaches (`postingSegments`) and the posting
dialog's **Level** options all read it. Until the table is imported the list
is empty, as the mercenary and specialist lists beside it are.

**The weekly arrival split.** The shares of a month's pool that arrive in
its first and second weeks, and the second week's floor, are the imported
`availability.arrivalProse` table (RR 162, the prose beneath the
availability grids' introduction: `firstShare`, `secondShare`, `secondMin`),
read by `rules/availability.mjs > arrivalShares`. `rules/dice.mjs >
arrivalSplit` is the procedure: the first share rounds up, the second rounds
down but never below its floor or past what week 1 left, and the remainder
arrives in week 3. A table that is not imported, or reads a share of nothing,
shares past the whole or a fractional floor, gives no shares, and then nothing
is scheduled: a generic posting is refused `arrivals-missing` before any fee
or roll, once the sender's own refusals (`not-yours`, `criteria-required`)
have answered (a directed search replaces pool members and arrives nowhere, so it
is not), a due month roll is deferred with the market kept as it stands,
and a network supplement is not rolled. The refusal and the deferral show
no message; the board stays as it was.

**Bulk rows.** Mercenaries, and specialists whose largest market counts them
by a multiple, arrive as one candidate row per week with a `quantity`
(`isMassSpec`, `engine/recruitment.mjs`). An offer names how many of the row
it reaches, and each head answers for itself (`rules/bulk-offer.mjs`): the
hiring page rolls the first head, the same seat rolls the rest with the same
modifiers on the imported hiring column and posts them on one card, and the
GM side splits the row by answer (`splitBulkRow`). The heads not offered keep
the row's id; each answer is a row of its own with the original's segment,
arrival time and wage, a refusal recorded on the refusing rows, `slandered`
on the slanderers' (one `slander` entry per head). The accepting heads are
hired as one actor of that `quantity`, the élan heads as a second, and a
signing bonus is paid per head hired. A unit assembled by Hire as Group takes
its count the same way (`takeFromRow`): the taken heads are a hired row, the
rest stay on the market.

**The hiring figures.** The Reaction to Hiring Offer's result column and the
figure each earlier refusal and each slander adds are the influence feature's
imported `hiringOffer` table (`docs/influence/MODEL.md`, "Printed pages"),
read here by `rules/hiring-offer.mjs`. The hosted hiring page, this feature's
own `reactionToHiring` throw (handed the column as `outcomes` and the two
figures as `stepValues`), a peaceful monster offer, every further head of a
bulk offer and the core influence roller's slander row all read it, so no two
of them can answer on different edges. The `throws` config carries none of
it; a throw that needs a figure the world has not imported does not open, and
the core roller's slander row stays with its count, adds nothing, and has the
page as its tooltip.

**A network posting.** A posting made with the employer's mercantile network
(`network`; the posting dialog offers it to a holder and ticks it where the
markets feature counts the market as known to them) reads the market at the
class `effectiveMarketClass` gives that employer. A directed search rolls at
that class. A generic posting keeps the town's shared pool and adds, for each
segment it reaches (`postingSegments`), what a roll at the network's class
finds beyond the town's roll (`networkSupplement`). Those people are ordinary
shared-pool rows (they arrive by week, churn weekly and go with the month)
stamped `networkFor`: only that employer's owners see them on the location
sheet, and only that employer hires them (`hire`, Hire as Group, and the
recruit dialog before any roll). Each segment rolls once per employer per
market month, the roll kept in `networkRolls` so a notice taken down and
posted again finds it. The weekly fee is charged at the class the search
reads (`feeMarketClass`); without the network it is the town's.

**A fee the purse refuses buys nothing.** `chargeWeeklyFee` spends first and
posts its roll card only once the coin has moved. A refused first week
(`fee-refused`) writes no posting, no ledger row and none of the month's
silent rolls; the asking seat is told so. A refused later week, or one whose
named employer no longer exists, closes the posting where it stands — it
stops granting its candidates and its directed re-roll — and the market log
says so (`feeRefused`). A Judge's search with no employer is never refused.
The refusals are `spendGold`'s: a short purse, a place on a map the employer
is not on, a relay nobody answered.

**A directed search's steps.** A search by class and level, by class
proficiency, and a commissioned search each move the class's rarity by a step
the importer read from the search modifiers (`searchSteps`: `levelPerAbove1`,
`cpPerRank`, `commissionedShift`), and the posting dialog names the step in
force; a step the world lacks leaves its page reference alone in that place.
It refuses the search `tables-missing` before any die, with no message. A directed posting renews each month from its stored spec, where a
blank rarity override names no tier; a commissioned posting, and one that ran
a whole market month (`advertVeteran`), renews as a commission. A general-proficiency
search reads its level from the imported level die and zero band
(`rollProficiencyLevel`); without either, every such henchman rolls the Random
Henchman Level table. A seat that cannot write the place sends its posting to
the GM over the relay (the `createPosting` handler), which answers `{error}`;
the posting dialog shows a refusal by its `posting.error.*` key and says
submitted otherwise.

**Who posts what.** Permission is Foundry's: a seat posts for an employer it
owns (`createPosting` refuses `not-yours` otherwise), and a seat that owns the
place writes it directly. One read of the role stays, and it is the act, not a
permission. A GM seat's directed submit sends no `requestUserId` (`runRelayed`
and the dialog both send a GM as null), which makes it a placement (`gmAdd`):
the named candidate is minted with no fee and no search, and a player reaches a
candidate through the paid search. The level-only kind, "Henchmen by level", is
the module's own narrower search and no listed search type; it is open to any
seat that may post for the employer, a paid search like the general post, and
a post of it from any seat raises one notice (`posting.levelOnlyNotice`). The
directed kinds' `criteria-required` checks ask for a missing field, not for a
seat.

**A drop on the Recruitment tab.** Dropping an NPC actor on a place's
Recruitment tab adds it as a special hire (`addSpecialHire`); who may drop is
the place's (`docs/location/MODEL.md`). The row records who placed it
(`origin`: `gm` for a GM seat, `owner` for a player's seat, `found` from
an adventure), shown in the row's Origin column.

## 3. `HenchmanRecord` (hireling flag)

Serialized DataModel at `actor.flags["acks-extras"].record`
(`scripts/data/henchman-record.mjs`):

- `origin`, `locationUuid`, `settlementName`, `employerUuid`, `hiredTime`.
  `enrollHenchman` (`engine/hire.mjs`) puts an existing character on a roster
  with no hire behind it, as an imported official sheet does: origin `manual`,
  no location, the loyalty start set so the henchman reads the score given
- `rolled.*` — recorded roll results (the six attributes, double-d100 class,
  level die, template) for the future class-autogeneration module, and the
  hit points rolled at hire (`hpRoll`, `hpSteps`) or why none were
  (`hpUnrolled`, below). The attributes are the imported
  `people.hirelingAttributes` formula (JJ 252) thrown once per attribute, in
  the sheet's order, at hire (`rollAttributes`, `rules/candidates.mjs`); with
  the table unread nothing is rolled, the candidate and the record carry no
  attributes, and the hireling is created with the sheet's own scores. The
  Service panel's score row is then absent; with scores recorded, its tooltip
  names each, then the page (JJ 252). A Judge's override of the table in the
  Ruledata Browser is the formula the next hire throws
- `terms.*` — wage + basis, the two shares (`treasureShare`, `xpShare`: null
  until a Judge sets one, see "The shares" below), signing bonus and
  `signingBonusOwedGp`, `lastPaidTime`, `arrearsGp`, `vassalDomain`

**Hit points at hire.** `hire()` (`engine/hire.mjs` `rollHireHitPoints`)
rolls a new henchman's hit points through the classes feature when the
actor stands at 1st level or above: the class its `details.class` names
(`classForActorAsync`, which matches a class's name or key) rebuilt level by
level by `rerollHitPoints` — the arithmetic, the write of maximum and
current points and the climbs' `hpAt` record are the classes feature's
([../classes/MODEL.md](../classes/MODEL.md), "Hit points"). The record keeps
the maximum and each level's roll. With no class matching, or a class whose
rows carry no hit dice, nothing is rolled or written — `rerollHitPoints` is
never reached without a class, since it would otherwise fall to the system's
default hit-dice formula — and `hpUnrolled` names which was missing
(`rules/service.mjs` `hireHitPoints`). A 0th-level hire attempts nothing.
A candidate whose class key is `special` (`JUDGE_PICK_CLASS`, the Judge's
pick) is hired with `details.class` empty (`hiredClassName`), so no class is
bound and nothing is rolled; `hpUnrolled` is `judgePick`. The Service panel
reads "Judge's pick" there, and offers Pick class to a seat that owns the
hireling (`offersClassPick`; the click handler reads `actor.isOwner` too),
which opens the classes feature's picker on the hireling; binding a class there rolls its hit points. A hire recorded before
this wrote `special` into `details.class` and `noClass` into the record; the
panel reads both as the Judge's pick. The level-up wizard's kept roll (`levelUpRoll`) belongs to a climb in progress
and is not written at hire.

**A signing bonus the employer cannot pay.** Both hire paths pay the bonus
through `paySigningBonus` (`engine/hire.mjs`), which wraps `spendGold`. A
refused payment never stops the hire: the full bonus is written as
`terms.signingBonusOwedGp` beside the agreed `signingBonusGp`, a
`signingBonusOwed` event is logged, and the refusal is recorded as a
calamity through `recordCalamity` (`engine/events.mjs`), as a missed wage is, its note the
`ACKS-HENCHMEN.hire.signingBonusCalamity` string: the calamity counter, the
imported calamity figure as an uncompensated ledger entry (none where it is not
imported), and then the loyalty throw: under `autoRollCalamity` it opens at
once, but only on a GM's seat (the throw is a Judge secret); on a player's
seat, or with the setting off, the Judge's card is posted instead. A hire on a
place the player owns runs on the player's seat, so its unpayable bonus takes
the card. Like the
missed-wage calamity it does not set `special.pendingCalamity`, which is the
downed watcher's. It is kept apart from `arrearsGp`, which
a payday bills and `forgiveWageDebts` zeroes as wages. It is cleared by
`payOwedSigningBonus` (the employer pays the hireling through `spendGold`;
paid, the figure is zeroed and `signingBonusPaid` logged, refused, nothing
changes and the seat is warned) or by `forgiveSigningBonus` (zeroed with
`signingBonusForgiven`, no coin moved, `arrearsGp` untouched); both run on a
seat that may edit the hireling, refusing any other silently, and both are on
the api and the Service panel (§4d). Neither touches the
calamity recorded at hire: it has already happened, and a later payment does
not undo it.
- `loyalty {start, permanents[]}` / `morale {base, permanents[]}` — the
  ledgers (`loyalty.start` is nullable, "A loyalty can be blank", below);
  **effective scores are computed at read time** (base + permanents +
  employer CHA + employer effect bonuses) so transfers recalculate (RR 163),
  and held to the range the system's data model gives the field for the
  hireling's actor type (`lib/score-bounds.mjs` `loyaltyBounds` /
  `moraleBounds`, which the adapter re-exports, read off
  `CONFIG.Actor.dataModels[type].schema`: a monster's morale field is
  bounded apart from a character's). The `rules/` helpers take those bounds as
  an argument and hold no range of their own; with none handed in a score is
  rounded and left open. `morale.base` is nullable: a market mercenary's is its
  troop type's imported figure and a market specialist's its group's
  (`rules/wages.mjs` `hiredMorale`, below), every other hire's is null, and
  null reads as the sheet's own Morale field
  (`rules/service.mjs` `moraleParts` says which, `from: "record" | "sheet"`, and
  the Service panel's base tooltip follows). Zero is a figure.
  Each entry carries `compensated`: RR 166 penalties (permanent wounds,
  tampering side effects) apply only *while uncompensated*, so the hireling's
  owner suspends one from the roster ledger or the Service tab
  (`setPermanentCompensated`, which refuses a seat that does not own the
  hireling) and it stops scoring **without leaving
  the record**. Nothing sets it on its own — not even the wage-arrears repair,
  which compensates instead of deleting so the forgiveness stays auditable and
  reversible
- `counters {calamities, levelsGainedInService, startLevel}`
- `events[]` — capped log (hired, calamity, rolls, wages, wounds, transfer…)
- `special {skipCalamityLoyalty, noSlot, pendingCalamity, irrefusableResult}`

Employer-side flags: `monsterHenchmenList[]` (monster roster — core
`addHenchman` accepts only characters), `retainBonus` (manual extra slots),
`apparent {monthlySpendGp, lastCheckTime}`.

A monster hireling's employer is held in three places that agree: the
employer's `monsterHenchmenList`, the monster's `retainer.managerid` and the
record's `employerUuid`. `engine/monster-employer.mjs` `assignMonsterEmployer`
is the one writer, called by `hireMonster`, by the roster's Transfer (which
leaves core's `addHenchman` / `delHenchman` alone for a monster) and by the
monster sheet's **Serve as henchman of…** (`monsters/monster-actions.mjs`
`serveAsHenchman`, which never writes core's `henchmenList`); it removes the
monster from every other actor's list. Each caller announces
`HOOKS.ROSTER_CHANGED` for the new employer and for every actor `previous`
hands back.

The henchman limit (`acks-adapter.mjs > getRetainMax`) is the imported base
(`wages.henchmanLimit`, RR 168, read by `rules/wages.mjs > henchmanLimitBase`)
plus the employer's Charisma modifier (`system.scores.cha.mod`), plus the
typed `retainBonus` effects, plus that manual flag. An employer with no
Charisma score (every actor but a character), or a world that has not
imported the base, has no limit: `max` is null, no hire is refused or warned
for it, and the roster shows the limit as unknown. `checkHenchmanLimit`'s
`why` (`acks-adapter.mjs > retainGap`) says which gap it is, the actor's own
first, and the roster's limit note names an actor's own gap in its tooltip
(§4d); the import gap's tooltip is the page that prints the limit (RR 168)
alone.

The highest henchman level an employer may seek
(`rules/wages.mjs > maxHenchmanLevel`) is the imported ladder
(`wages.employerLevelCap`, RR 168): rungs of employer levels, each with the
level it allows, the last open above and rising by its `perLevel` for each
level past its floor. A domain ruler may seek any level below their own,
whatever the ladder says. The posting dialog judges a leveled henchman search
against the level the candidates believe the employer to be, the presented
one where a level is presented, and refuses a search above the cap. Where
the world holds no rung for that level the cap is null and nothing is
refused.

**The shares.** What a henchman takes of found treasure and of an
adventure's experience are two imported tables of the `wages` document, each
one fraction read from a sentence of the Rulebook: `wages.treasureShare` (RR
162, the hiring rules) and `wages.xpShare` (RR 311, the experience chapter's
division rule; the hiring chapter states it a second time, which the importer
does not read). `rules/wages.mjs > importedShare` returns the figure or null
for a table that is unread, blank or not a number, and `importedShareCite` the
page its import recorded. `resolveShare` picks the figure in force: the
record's own `terms.treasureShare` / `terms.xpShare` where it holds a number,
else the imported one, else none, with `from` naming which answered (`record`,
`imported`, null). A Judge changes the imported figure in the Ruledata
Browser's override layer, and one henchman's in their record. Nothing stands
in for a figure that is neither: the Service panel's Share row is blank, and Deal XP (`formation/xp-shares.mjs > shareFor`)
gives that henchman no computed share, reason `notImported`, and lists them
among those taking none. A record written before the shares were imported
keeps the figure it stored, which counts as its own. Nothing in the module
writes a record's share; it is set by writing `terms.xpShare` or
`terms.treasureShare` on the record flag.

A level gain in service (`engine/events.mjs`, the actor-update watcher on the
primary GM) earns the permanent morale bonuses of the imported
`wages.levelMorale` table (RR 166). `rules/wages.mjs > levelMoraleRungs`
reads it as rungs `{level, bonus}`: the page names one by the level a
hireling leaves, which keys the rung one above it, and one by the level
reached. `levelMoraleBumps` gives the rungs a gain from the record's known
level crosses, and the watcher appends one `morale.permanents` entry per
rung, reason `levelGain`, its note naming the level. With no rung imported
it is null: no entry is recorded and the level-gain card is the same. A gain made then is not made up by a later import. Entries
recorded before the levels were imported carry reason `firstLevel` or
`fifthLevel` and read as the same level-gain label.

Hire as Group links an officer as the unit's commander and caches the
officer's morale modifier on the group (`unit.officerMoraleBonus`), which
`commandMorale` adds to the unit's morale while that officer is up. The
figure is held to the field's signed range, so a modifier that lowers morale
keeps its sign. `rules/wages.mjs >
officerMoraleModifier` answers it: a `mercOfficer*` row reads its own row of
`wages.mercenaryOfficers` (RR 171: its Officer Characteristics grid, read
by `TABLE_RECIPES.wages.tables.mercenaryOfficers` into one row per title,
`{title, level, moraleModifier}`, the title lowercased to match
`officerTitle`; the same row's `level` is the unit's command level,
`commandLevel` in `engine/hire-group.mjs`), a marshal or master mariner reads the
imported `wages.officerMorale` table (RR 166, the Morale paragraph's figure
for the officer roles), and any other specialist type adds none. A table that
is absent, blank or not a whole number answers null, the group stores null
(the field is nullable, and `commandMorale` counts a null as nothing). A Judge changes the figure in
the Ruledata Browser's override layer. A group hired while it was unread keeps
the null; it is not made up by a later import. A `mercOfficer*` officer with no
row for its title (or a row with no level) stores a null modifier, and the
command level falls back to the employer's. Neither the modifier nor the level
is drawn as a figure on any sheet or card: the modifier enters `commandMorale`
and the level the over-command check, so there is no face for a tooltip to sit
on.

A market hire's base morale is `rules/wages.mjs > hiredMorale`, by kind, and
the group hire reads the troop's through the same function. A mercenary takes
the troop type's own `wages.mercenaryWages` row (RR 166), read by the type the
wage row is keyed by, so the combined composite/longbow entry answers the
settlement's variant. A specialist takes `specialistMorale`, by the group the
page prints a figure for (RR 166, the Morale paragraph): an officer role (a
marshal, a master mariner, a mercenary officer) the imported `wages.officerMorale`
figure, a rower or sailor `wages.specialistMorale.crew`, a navigator, ship
captain or scout `.navigators`, and every other specialist `.standard`. A henchman
has none, and the record leaves it to the sheet's own Morale field. A figure
that is absent, blank or not a whole number answers null, the record or stack
stores null (`unitMoraleOf` counts a stack's as nothing), and the Service panel
reads the sheet's field. A Judge changes a figure in the Ruledata Browser's
override layer; a hire made while it was unread keeps the null.

Hire as Group warns when the unit is larger than its officer can personally
lead (RR 169), and the figures are the imported `wages.commandCapacity` table:
three rungs, each a minimum leader level and a count of infantry and of cavalry.
`rules/wages.mjs > commandRungs` reads them as rungs `{level, infantry, cavalry}`
in ascending order of level, the whole table or none (a ladder with a rung
missing would rank an officer below every rung they hold). The group's
`commandStatus(rungs)` (lib `group-logic.mjs`) holds the officer's cached level
against the highest rung it meets, and each arm of the unit against its own
count of that rung, a unit of both arms being over where the two shares of
their counts pass one (lib DECISIONS, "The command capacity is read off the
page, all three rungs"). Three states: no rung imported answers null and the
hire shows no warning and no text; an officer under the lowest rung is over
for any troop (`group.overCommandRank`); a rung in force compares and names the
rung's two counts (`group.overCommand`). A Judge changes the figures in the
Ruledata Browser's override layer.

The Hireling Loyalty roll counts a henchman's levels of apparent difference,
the employer level claimed at hire (`terms.claimedEmployerLevel`) less the
employer's own (RR 168). What each level costs is the `influence` document's
imported `apparentLevel.perLevel`. The influence-hosted page reads it
(`docs/influence/MODEL.md`, "Printed pages"), and so does this feature's own
throw: `openLoyaltyRoll` hands `rules/loyalty.mjs > apparentLevelPenalty`
in as the stepper's per-step figure. Unread, the throw takes no figure for
the count.

**Loyalty results and starts are the import's.** `data/throws-data.mjs`
ships no outcome table and no opposite-alignment figure; these, and the
loyalty a result changes or a hire starts at, are read from the Judge's
`influence` document and handed in by the opener:

| Figure | Table (page) | Reader | Without it |
|---|---|---|---|
| Hireling Loyalty's result column | `hirelingLoyalty` (RR 166) | `rules/loyalty.mjs > hirelingLoyaltyOutcomes`, with the natural-roll clamps naming their rungs | the fallback throw posts its total and names no result; nothing is applied |
| The permanent change of a Grudging or Fanatic result | `loyaltyChanges.grudging` / `.fanatic` (RR 166) | `loyaltyDeltaForOutcome` | no change is applied |
| What an Accept with élan adds to a start | `loyaltyChanges.elan` (RR 166) | `engine/events.mjs > elanFigure` | nothing is added |
| A hire's starting loyalty | `loyaltyChanges.start` (RR 166) | `rules/loyalty.mjs > hireStart` | the record's start is null: the loyalty is blank |
| A mercenary officer's starting loyalty | `baseLoyalty.mercenaryOfficers` (RR 171), in the `wages` document | `hireStart({officer: true})` | as above |
| The permanent change per level gained | `loyaltyChanges.levelGain` (RR 166) | `onUpdateActor` in `engine/events.mjs`, times the levels gained | no entry is recorded |
| The permanent change per calamity | `loyaltyChanges.calamity` (RR 166) | `recordCalamity` | no entry is recorded |
| The Irrefusable Offer's result column and opposite-alignment figure | `irrefusableOffer` (MM 351) | `rules/irrefusable.mjs > irrefusableOutcomes`, `oppositeAlignmentFigure` | the throw rolls, names no result and hires nothing; the checkbox shows a dash and adds nothing |
| The start of each entering Irrefusable result | `irrefusableOffer.hesitateLoyalty` / `acceptLoyalty` / `elanLoyalty` (MM 351) | `irrefusableStart` | the monster is not hired |
| The start of a feigned acceptance (Betrayal, Escape) | `loyaltyChanges.forcedServitude` (RR 166) | `irrefusableStart` | as above |

**A loyalty can be blank.** The record's `loyalty.start` is nullable, and a hire
whose start is not imported records null (`startingLoyalty` answers null; élan
adds only to a start that was read; zero is a figure). Every module hire writes
core's `system.retainer.loyalty` with the effective score or an explicit null
through `adapter.setLoyalty` once the record exists, so the two always agree.
The field's own range and nullability are core's: its `NumberField` declares no
`nullable`, and Foundry's default is nullable.

With no start, `effectiveLoyaltyFor` reads the sheet's Loyalty field when it
holds a number, as the whole score (`effectiveLoyalty`'s `sheet` argument; the
Service panel labels the start `from: "sheet"`), and otherwise answers null.
`adoptSheetLoyalty` derives a start from a typed score (the score less the
permanents counting, the employer's Charisma and the employer's powers,
`startFromSheet`); it runs before `addLoyaltyPermanent` appends and from the
actor-update watcher when the field changes by hand and the update does not carry
`LOYALTY_WRITE_OPTION`, the option every `setLoyalty` sets. Syncing again leaves
an adopted score where it is.

A blank shows as an empty figure on the Service panel (value and start part), the
roster row, the Rolls tab row, the Stats tab field, the Follower Card and the
Statblock row, each with the page reference
(`lib/score-bounds.mjs > blankLoyaltyCite`) as its tooltip. A loyalty roll for a
hireling with no score is refused with a warning naming the sheet's Loyalty
field: a guard at the top of `openLoyaltyRoll`, and lib's
`patches/loyalty-roll.mjs`, the one wrapper on core's `Actor#rollLoyalty`, which
every other Loyalty button ends in.

An Irrefusable start is the whole start: no élan figure is added to it. An
offer to a captured monster is applied the same way from either surface. The
influence-hosted page names its results in this feature's vocabulary
(`rules/irrefusable.mjs > IRREFUSABLE_OUTCOMES`, the top rung `acceptElan`),
and on its roll-complete hook `integrations/influence.mjs >
applyIrrefusableResult` hands the monster, the employer and the result to
`applyIrrefusableOutcome`; the fallback throw calls the same function. A roll
that named no result (the column is not imported) hires nothing. The
provenance of an applied figure (`engine/events.mjs > originText`: the page,
the Judge's override, or the page alone where nothing is imported) rides in the ledger entry's note for a
loyalty change, in the hired event's note for a monster's start, and in the
opposite-alignment checkbox's tooltip. A Judge edits any of them in the
Ruledata Browser's override layer.

## 4. The Active Effect contract (data-driven modifiers)

**Mechanics live on proficiency/power Items as Active Effect changes — never
hardcoded name lists.** Any effect change keyed `flags.acks-extras.<domain>`
feeds that domain (`scripts/effects.mjs` collects them at each roll or
computation):

| Change key (`flags.acks-extras.`) | Feeds | Example |
|---|---|---|
| `hiring` | Reaction to Hiring Offer rolls | Diplomacy, Beast Friendship (animals) |
| `loyaltyRoll` / `moraleRoll` / `obedienceRoll` | those 2d6 throws | Inspire Courage (morale rolls) |
| `retainBonus` | henchman limit (Charisma + …) | Leadership, Blood of Kings |
| `baseLoyalty` | starting/effective loyalty of hires | Blood of Kings |
| `henchmanMorale` | employer's morale modifier to hirelings | Command, Battlefield Prowess (led) |
| `marketClass` | market-class shift (equipment, hiring, a venture's class option) | Mercantile Network — situational; counted where the markets feature says the market is known to the employer (`docs/markets/MODEL.md`, "Known markets") |
| `moraleBase` | added to hirelings' base morale | Utter Domination |
| `skipCalamityLoyalty` | boolean: no loyalty rolls on calamity | Utter Domination |
| `recruitKinds` | unlock henchman kinds (CSV string) | Beast Friendship → `animal` |
| `reactionRollTwice` | roll 2d6 twice, take better/worse | White Luck Presence |

Effect-level metadata (on the effect's own flags, `flags["acks-extras"]`):

- `condition` — i18n key/text; its presence marks the bonus **situational**:
  roll dialogs render it as a toggle (GM/player decides applicability).
  Without it the bonus is always-on (locked, pre-applied).
- `target` — scope note appended to the label (e.g. "animals").
- `label` — display override (defaults to the effect/item name).

The Judge's tool for a network without a re-import: one Active Effect on the
power with the change `flags.acks-extras.marketClass` (the class option) and,
for ventures, `flags.acks-extras.marketImpact` (the impact option, markets'
key), each with the page's value, and the `condition` flag set.

Interop: hiring rolls **also honor the influence feature’s**
`flags.acks-extras.reaction` effects (with their `situational`/`tone`/
`label` flags). Bribery is detected by name to select the cheaper
signing-bonus scale.

**Imported powers.** No pack ships ready-made items carrying these effects.
The abilities a world holds come from the Judge's own books through the
importer, which writes its typed effect model, not these change keys. For
`hiring` (typed target `reaction`), `retainBonus`, `baseLoyalty`,
`henchmanMorale` and `marketClass` (`effects.mjs > TYPED_TARGETS`), the
collector reads the typed modifiers whose value the importer located on the
power's page (`lib/effect-scan.mjs > abilityModifiers`), wherever the item
carries no Active Effect on that key; for `hiring`, an influence `reaction`
effect on the item also sets its typed value aside. These reads know nothing
of the roll's tone or target, so a typed modifier with a condition, tones or a
target scope is situational; so, on a roll (`hiring`, `henchmanMorale`), is one
from an entry the importer marks unaudited. The limit, base loyalty and class
shift are sums with no row to offer, and take the located value audited or
not. A "See X." power takes X's located value through the importer's alias.
Only a self modifier is read; one the page aims at an opponent is not the
holder's figure (`abilityModifiers`' `appliesTo`, default `"self"`).

**Presence without a value.** `config.mjs > NAME_PRESENCE` recognizes these
powers by name only to say they are held: no name ever supplies a value. A
power held by name with neither a located value nor an Active Effect on a key
its domain reads (for `hiring`, the influence `reaction` key counts) adds
nothing, and `unvaluedPowers` names it where the value would apply — the
henchman-limit refusal (`hire.mjs > limitReachedMessage`), the roster's note
over the limit and base loyalty, a locked, unticked row at no value in this
feature's own hiring and obedience dialogs (`unvaluedDialogModifiers`), and a
note naming it on the influence-hosted hiring and obedience pages
(`unvaluedNoteRows`, carrying the item's id). For `skipCalamityLoyalty`, which
has no value, presence is the whole of the power.

**On the influence-hosted pages.** The influence roller reads its own change
keys and the abilities' typed values for the page's roll family, and nothing
of this feature's domains. So each opener (`integrations/influence.mjs`)
offers the employer's rows for the domains the page would otherwise miss, as
`ctx.offeredModifiers` (`offeredRows`): `hiring`-key Active Effects alone on
the hiring page, since its influence reaction effects and reaction values are
the page's own reads; `obedienceRoll` and `henchmanMorale` on the obedience
page, whose own reads are the hireling's; `loyaltyRoll` on the loyalty page.
Every row names the item it rides, so the item's typed value on the page
stands aside for it, as here.

## 4b. Core's two wage methods

Core's actor class has two wage methods, and this feature wraps both
(libWrapper MIXED, registered at `init`).

**`getTotalWages`.** Core reads `system.henchmenList` there and dereferences
each id without checking, so one deleted hireling throws inside the character
sheet's `_prepareContext` and takes the whole sheet down. Core has no deletion
cleanup, so the ids accumulate. Three layers answer it, all in `repair.mjs`:

| Layer | What it does |
| --- | --- |
| `registerDeletionCleanup()` | on a hireling's delete, clears its id from every employer's list and any `managerid` naming it — the ids never accumulate in the first place; an actor deleted in the same operation (`options.ids`) or gone by the time its turn comes is skipped |
| `sweepAtReady()` | one GM-side pass for the ids a world already has, under the `autoRepairReferences` setting (default on) |
| `installWageGuard()` | the wrap on `getTotalWages`: it skips a missing hireling instead of throwing, so a sheet renders even mid-repair |

**`payWages`.** It is what the system sheet's Hirelings tab calls from its Pay
Wages button. Core's method takes a month's total off the coin rows on the
employer, lands it on nobody, records no payday and posts a chat card.
`installWagePayment()` in `engine/events.mjs` wraps it and never calls it: a
character's payday goes to `payWagesFor` (§4c), and for any other actor the
wrap returns undefined, as core's method does. Both sheets' Pay wages controls
therefore run one payday.

**Both wraps live here rather than in `lib/`** — the module's default home for
overrides of core logic — because the methods they replace read
`system.henchmenList` and `system.retainer.wage` and compute a wage from them.
That is this feature's rule, and lib would be owning a henchmen formula. One
owner each: nothing else in the module wraps `getTotalWages` or `payWages`.

A wage clock is never given a numeric initial. Zero is a real `worldTime`, so an
unset clock has to materialize as null or the billing guard cannot tell "never
enrolled" from "hired at the dawn of the world".

## 4c. A payday

**What is due.** `wagedOf(employer)` is the roster entries paid a wage, each
with its record and its monthly cost (a vassal is not among them, nor an
entry whose wage comes to nothing: a mercenary or specialist whose wage is
stated nowhere, or a henchman's before the wage table is imported), and
`unitsOf(employer)` the group actors whose `unit.employerUuid` names the
employer. `dueOf(employer, time)` is what a payday at that time would bill:
each entry whose wage clock is a whole month or more behind, for as many
months as it is behind. `wageBill(employer)` reads those three and answers
`{due, count, monthly, nextDue}`: the gold a payday would bill now, how many
entries that is, what the roster costs a month, and the world time at which a
payday would next bill more than it does now. That time is the nearest month
boundary ahead on any wage clock that has started, and null while none has.
The Followers tab's wage line and its Pay wages control read the bill
([character-sheet MODEL](../character-sheet/MODEL.md)), and a payday with
nothing due tells its seat the days until `nextDue` (`time.mjs` `daysUntil`:
a part day counts as a whole one).

**Where a wage lands.** `runPayday` pays each due entry by `transferCoin` with
`upTo`: the employer's own coins land where the hireling keeps arriving coin,
on the row of their kind, and what the employer's coin cannot represent
exactly books as arrears on the record. A wage states no reach, so both sides
take the world's standing one (docs/lib/MODEL.md, "Currency"); the check that
a payday can be covered reads `getGold`, which counts the same stores. A paid
unit is billed the same way and its coin sits on the group actor, whose sheet
lists it as the unit's purse. An employer reaches the unit it pays through
the unit's `system.unit.employerUuid`, as it reaches a hireling through the
roster.

A part-paid wage is logged on the hireling as what moved and what is owed.

A transfer that is refused (the two are not together) has said why and moved
nothing, so no payday is recorded for that entry, its month stays due, and
the `wagesPaid` hook counts neither the entry nor its gold. When every entry
is refused the hook does not fire, and `runPayday` answers `refused` with the
ids of the actors left unpaid (`payees`) and the `reason` their refusals
share, when they share one. A payday that paid some entries and was refused
others answers `paid` and carries the same `payees` and `reason`.

**Which seat runs it.** `payWagesFor(employer)` is the one entry: the
Followers tab's control, the system sheet's button (§4b), the roster app and
the Judge's wage card all call it. A payday writes the employer, each managed
hireling's record and each paid unit (`payrollOf`). The seat runs it itself
when it is a GM's, or when it owns the employer and every one of those;
otherwise the whole payday is handed to the GM (`henchmenPayWages`), whose
seat checks that the sender owns the employer and runs it from the employer's
uuid alone. Marking a payday missed is the Judge's and is never relayed. With
no GM connected the lib's transport says so and nothing is written.

**What the seat is told.** `runPayday` answers a status and `tellPayday`
turns it into one notification on the seat that asked: nothing is due, the
employer cannot cover the month, the wages are not this seat's to pay, or
what was paid and, on a part-payment, what is still owed. A refused transfer
says why on the seat that ran the payday: the warning is `transferCoin`'s
own. A payday refused whole is therefore told no further on a seat that ran
it. A seat that handed it over is told once, from the answer: the refusal and
who went unpaid where the wording holds a sentence for the `reason`
(`ACKS-HENCHMEN.wage.refusedBecause.<reason>`), and otherwise that nothing
was paid. A handed-over payday that paid some entries and was refused others
tells the asking seat what was paid and, in the same notice, who went unpaid
and the shared `reason` where the wording holds a sentence for it
(`ACKS-HENCHMEN.wage.unpaidBecause.<reason>`, else `wage.unpaidNote`); the
seat that ran it has heard each refusal from `transferCoin`. No chat card is posted. The `wagesPaid` and `wagesMissed` hooks
fire on the seat that ran the payday, which is the GM's when it was relayed.

A signing bonus and a week's recruiting fee are paid where the hire is made:
they state the market as their reach, so they draw on coin on hand and coin
that market keeps for the employer.
A hire applied on the Judge's own seat declares the signing bonus a Judge's payment
(`judge`, from `judgeDeclares(payload.requestUserId)` in the hiring outcome
handler), so a refusal of its reach is waived and told, as a posting's fee is. A
hire a player's request relayed, and a queued hire materialized later
(`materializePendingHires`, which replays a player's hire on the GM seat), pay as
a player's.

**The Judge's reminder.** With `wageReminders` on, every forward move of the
world clock runs `checkWagesDue` on the seat that processes time (lib
`onWorldTimeAdvanced`). For each employer it enrols newcomers and reads
`dueOf`, and it whispers the GMs a wages-due card, speaking as the employer,
with Pay and Mark missed buttons. Each month owed is reminded once: the card
is posted only when the latest month boundary owed (`paidThrough`) is past
the employer's `flags.acks-extras.wageRemindedThrough`, and posting writes
that boundary there. A payday moves the boundaries on, so the next month
owed is reminded once again. Ticks are queued (`queueWagesDue`), so each
check reads the mark the one before it wrote. A tick writes nothing else
about wages except the clock `enrollNewcomers` starts for an unenrolled
entry: no coin, arrears, loyalty, morale or calamity.

## 4d. The Service panel and the roster

Two surfaces read the record on the lib frame's vocabulary
([../lib/MODEL.md](../lib/MODEL.md), "The sheet frame"). The decisions are
pure (`rules/service.mjs`: the roster buckets, which kinds keep loyalty, the
wage clock, the loyalty and morale parts, the ledger order, the share words,
the slot kind); `service-view.mjs` reads an actor through them and localizes,
so a sheet renders what `buildServicePanel(actor, {pins})` answers and
decides nothing itself. Both are pinned by `tools/test-service-view.mjs`.

**The Service panel** (`templates/henchmen/service-panel.hbs`) is the
hireling's side of its record: it is the character sheet's Service tab, shown
only while `system.retainer.enabled` ([../character-sheet/MODEL.md](../character-sheet/MODEL.md),
"The tabs"), and the foot of the monster sheet's Service tab while the actor
serves ([../monsters/MODEL.md](../monsters/MODEL.md), "The tabs"). Standing
holds the loyalty score with its parts (start, permanents, Charisma, powers)
and the morale score with its parts (base, permanents, the employer's
`moraleBase` powers — `employerMoraleBase`, the same figure
`effectiveMoraleFor` adds), each a roll row the sheet's own `roll` action
throws and a pin for the folded bar; the Judge's **Obedience** row reads the
morale score, which is what `openObedienceRoll` throws on. Every figure on the
panel names its source in a tooltip (`.claude/rules/ui-tooltips.md`): a score
its parts and the page, held at the score's range where that cut the sum; the
wage whether it was agreed at hire, set on the sheet, or read off the wage
table at the hireling's level with the page that table was imported from
(`henchmanWageCite`, lib `citeOf`), or that it was neither agreed nor set; each
share whether it is the record's own or the imported table's (with
`importedShareCite`'s page, or "no page recorded" under a Judge's override)
(`shareFrom`; a share that is neither answers the page that prints it alone,
treasure's and experience's each their own, and a Share row with no value
carries that tooltip on its label, which a pointer can reach);
the counters and recorded rolls
that the record keeps them. A downed hireling's calamity
(`special.pendingCalamity`, which the event watcher sets when hit points
reach 0 and clears on the next update above it; no other calamity sets it)
puts a warning row first, badges the tab, dots
the band's in-service chip and, through the lib's `FOLLOWER_CARD_HOOK`
(`module.mjs`), dots the follower's name on the employer's compact card
([../lib/FOLLOWER-CARD.md](../lib/FOLLOWER-CARD.md), "What a feature
adds"). Terms are the wage, its basis, the two shares
said as words from the fraction in force (`shareKind`, or blank), the signing bonus (read as owed, in
the negative tone, where `signingBonusOwedGp` holds any), arrears and the
wage clock (days since the last payday against the month, in tone once it is
behind). Employer names the employer and the calamity and level counters,
and whether the hireling takes a slot. The ledger lists the permanents newest
first, a suspended one struck through; Events the last `EVENTS_SHOWN`;
Recorded rolls the candidate's scores where the record keeps them, and the
hit points rolled at hire with each level's roll in the tooltip, or a blank
value with what was missing in the tooltip. A
mercenary keeps no loyalty score (`keepsLoyalty`), so its Standing holds the
morale throw alone and says why.

Which seat sees which control: the Judge's throws (**Throw now** for the owed
calamity, **Obedience**) render and run on `game.user.isGM` alone, as secrets;
the compensated toggle renders for `canCompensate` (the hireling's `isOwner`)
and `setPermanentCompensated` refuses a seat that does not own the hireling,
silently; **Pay
wages** renders for a GM or an owner of the employer and calls
`payWagesFor(employer)` (§4c); the employer's name opens the employer for any
viewer. An owed signing bonus carries two controls on its row
(`signingControls`), both for whoever may edit the hireling: **Pay**, calling
`payOwedSigningBonus`, and **Forgive**, calling `forgiveSigningBonus` (§3). The panel is hosted by two sheets, so these are
not host actions: they carry `data-signing` and are wired by the henchmen
module's own `renderActorSheetV2` hook (`module.mjs`).

**The roster app** (`apps/roster-app.mjs`) is the employer's side. Its band is
the frame's, moved into the window header; the body is the limit rule (count
against `checkHenchmanLimit`, a thin bar, the Charisma and powers in the
note, the unknown-limit tooltip of §3, a warning row over the limit and
another naming the unvalued powers), the wage rule (`wageBill`: the month's
due or the monthly cost, **Pay wages** while anything is due, the two card
controls), the four bucket filters with their counts (`ROSTER_FILTERS`), and
a row per hireling: portrait, the name as the disclosure toggle (a button, so
a second copy of the window and the keyboard both reach it), the kind tags
(a "bonus owed" tag in the danger tone, the owed figure in its tooltip, while
`signingBonusOwedGp` holds any), loyalty, morale and wage with the wage's tone, and the controls the seat may
use. A control that writes a hireling is drawn on the row's `canAct`: the
window is editable (a GM or an owner of the employer) and the seat owns that
hireling (`owned`). A henchman's row then carries calamity, penalty, transfer
and dismiss, and a mercenary's or specialist's the morale throw, transfer and
dismiss; the henchman's loyalty and obedience throws are the Judge's secrets
and render on `isGM` alone; the sheet-opening control is open for everyone.
Transfer is drawn wherever the row can act; its select lists
only the characters the seat owns that are not in service and are not the
employer (`#transferTargets`), since a transfer writes the new employer's
roster, and its handler does nothing when none qualifies. In service is
`isInService` (`acks-adapter.mjs`): `retainer.enabled` with a `managerid`.
Core's `delHenchman` clears `managerid` and leaves `enabled` on, so a character
dismissed through core's sheet has no employer and counts as free. A transfer also
moves the hireling's ownership with it (`transferOwnership`): the new employer's
owners hold Owner, as a hire grants, and the players the old hire granted Owner
who do not own the new employer lose it. A seat that
does not own a hireling sees its row without those controls, and its ledger
entries read-only: a compensated one as a tick. An open
row adds the wage clock and the record, the last `ROW_EVENTS` events and the
ledger with its toggles (drawn on `owned`).

The loyalty throw the calamity opens is the Judge's secret. The two buttons of
the calamity card, `rollLoyaltySecret` and `waiveCalamityRoll`
(`registerEventEngine`), act only on a GM's seat: a card posted from a
player's seat is shown to that player as its author, and the buttons are
drawn there and do nothing. Dropping a character on the rows enrols it through
`enrollHenchman` when it is not in service (`isInService`); the drop refuses a
hireling already placed. Which rows are open and which filter is on are the window's
own state (`#ui`), not a flag.

## 5. Time model

Everything is anchored on `game.time.worldTime` seconds. A GM-client
`updateWorldTime` watcher processes every location idempotently (arrival
tranches, weekly fees, month rollover — watermarked, never double-charged).
Months are day-counted via the `daysPerMonth` setting (the v14 calendar month
component advances 0 seconds). Any worldTime clock works — Simple Timekeeping
is the recommended UI; fallback "Advance 1 week" buttons are gated by lib's
world-clock policy ([../lib/MODEL.md](../lib/MODEL.md)), the same switch dungeon
turns obey, and say so in a notice rather than doing nothing when it is off.

## 5b. Who serves whom

`engine/service-tree.mjs` reads the service pointers once for every surface that
shows them. `hirelingBuckets(employer)` is the Followers tab's and the
Hirelings grid's gathering: core's `getHirelings` resolved to live actors (it
returns snapshots), the monsters on the roster flag after the henchmen, then
the mercenaries and specialists. `hiredUnitsOf(employer)` is the group actors
whose `unit.employerUuid` names the employer, which the payroll reads as well. The tab draws a card for each hireling and none for a unit.
`hirelingBuckets` is the only gatherer of an employer's roster: `rosterOf`
flattens it in its order for the payroll (wages, enrolment, forgiveness and the
payday's documents) and for the roster window's rows and its whole-retinue sheet
buttons, and `checkHenchmanLimit` counts its henchmen bucket, so what an
employer is billed, evented and listed for, and what fills its henchman slots, is
what the tab shows. A monster employer has no list core reads, so it has none here, and
an id in the monster flag that is no monster is not on the roster.

`serviceNodes(employer)` reduces both to lib's organisation node
(`{key, parentKey, label, holderUuid, kind}`, docs/lib/ORGANISATION.md), so
`org-tree-logic.mjs`'s `orgChartView` draws the tree with no henchmen-specific
code. The employer is the root. Under each actor stand its hired units, then its
hirelings in the tab's order, and each hireling is an employer in turn, so a
henchman's own henchmen nest beneath them. A unit's officer has no node: the
unit's `officerUuid` names the leader, and lib's holder read draws it as the head
of the unit's row, so the actor the roster also lists as a specialist is left out
of the hirelings and a hired unit's officer is drawn once. An officer's own
hirelings, if any, are therefore not walked from this tree. `key` and `holderUuid`
are the actor's or group's uuid; `kind` is the category the data carries
(`retainer.category`, `unit.category`), blank at the root. A holder met a second
time is skipped, so a chain that loops ends. It reads and writes nothing: no
employer pointer is added to any actor, and a generated monster never gains one.
It is on the API as `serviceNodes`; lib's views take their rows from a host's
`units` and have no supplier for it, so a surface passes the nodes to
`orgChartView` itself.

## 6. Public API & hooks

`game.modules.get("acks-extras").api.henchmen` (mirrored to `globalThis.acksExtras.henchmen`):
apps (`openPostingDialog`, `openRecruitDialog`, `openThrowDialog`…), engine
(`createPosting`, `processLocation`, `processAllLocations`, `hire`,
`checkHenchmanLimit`, candidate rollers, `payWagesFor`, `wageBill`, `serviceNodes`,
`payOwedSigningBonus`, `forgiveSigningBonus`),
`getRecord(actor)`, pure `rules.*`, `tables`, `adapter`, `effects`, `time`.

Hooks fired (`Hooks.on("acksExtras.<event>", …)`): `postingCreated`,
`candidatesArrived`, `candidateRolled`, `hiringOutcome`, **`hired`**
(`{employer, actor, location, record, candidate}` — the class-autogen
module's entry point), `loyaltyEvent`, `loyaltyRolled`, `calamity`,
**`wagesPaid`** (`{employer, total, arrears, count}` — `total` is the gold
that left the employer, `arrears` what was booked as owed instead),
`wagesMissed` (`{employer, total, count}`), `rosterChanged`.

## 7. Cross-module facts — the "has X" fallback chain

Facts owned by WIP/future modules resolve through a chain, so those modules
supersede transparently later: **module API (if active) → actor flag →
inventory marker item → GM dialog.** Marker items are plain Items on the
actor whose name declares the fact with its value, e.g. `Stronghold: Border
Fort` (cost 15,000 gp). Used for: follower stronghold prerequisites and
social rank.

**Social rank** rides the same chain (`getSocialRank`): the actor flag `socialRank` (a number, or `{rank, title}`), then
a marker item `Rank: 3 (Baron)` — the number is the rung, the parenthesis the
title — or `Rank: Baron` for a title with no rung; nothing stated is null,
never zero. What a title is worth is the Judge's or the module that owns
titles; this feature only reads it. Its consumer is the influence feature's
status row (`docs/influence/MODEL.md`, "The modifier stack"), which reads the
fact through the api at call time.

**Standing moves a market too.** `effectiveMarketClass` adds the factions
feature's `marketClassShift` (asked through the api at call time, never
imported) to the employer's effect shift; at the default setting it is zero
and every market is exactly what the sheet says (`docs/factions/MODEL.md`).

## A market whose class is not known

A market has a class only from the Judge's override or from the imported
settlement table's bracket for its urban families (RR 352). With neither, or
with a count the table holds no bracket for, `system.marketClass` is `null`
and no figure stands in for it. `clampMarketClass`, `shiftMarketClass` and
every availability reader (`searchFeeFormula`, `henchmanExpr`,
`mercenaryExpr`, `specialistExpr`, `rarityExpr`, `rollMonthlyPool`) keep a
null a null, never reading it as the largest market. The engine then does
nothing for that market:

- `createPosting` refuses `no-market-class`, which the posting dialog
  swallows with the other silent refusals. A Judge's placement of a named
  level rolls nothing and still goes through.
- `rollMonth` rolls no month, and `processLocation` keeps the market it holds
  and leaves the month unrolled, as it does for unloaded tables.
- A posting's weekly fee is neither read, charged nor refused, and a directed
  search keeps its results unrolled; both resume when a class is set, the fee
  for every week not yet paid.
- `effectiveMarketClass` answers `null`.

## The followers roll

`apps/followers-dialog.mjs` `openFollowersDialog` rolls a class's follower
grants once the character reaches the level the followers rules name (RR
334-337) and posts them as a GM-visible card. What it reads:

- **The arrival level** is the `followers` document's `arrivalLevel` table (key
  `level`), read from RR 334 by a `proseValues` recipe whose anchor is the
  clause that precedes the figure. `rules/followers.mjs` `arrivalLevel` answers
  it as a whole number above zero, else null; `arrivalLevelCite` answers the
  page, null for a Judge's override. The level notification interpolates the
  figure and the page from the import.
- **The platoon size** is the `followers` document's `platoonSize` table (key
  `troops`), read from RR 335 by a `proseValues` recipe anchored on the unit's
  name and its opening bracket. `rules/followers.mjs` `platoonSize` answers it
  as a whole number above zero, else null, and `platoonCount(troops)` answers
  how many type rolls a troop grant makes: one per platoon or fraction of one, so
  the count rounds up, no troops make none, and null stands for a size not read.
  A troop line carries its platoon types, with the page the size was read from
  (`platoonSizeCite`, absent for a Judge's override), only when the count is a
  number; with the size unread no type is rolled and the line
  lists none.
- **Four tables, read by `importer/followers-binding.mjs`** from the raw reads
  of recipes in `importer/books/rr/table-recipes-followers.mjs` (the Followers
  by Class grid, each troop page, the companion level sentence), assembled each
  on its own, so a read that drifted costs its table and nothing beside it
  (`followerTablesImported` asks for all four):
  - `followersByClass`: one row per class, `class` its lowercased label,
    `stronghold` and `value` (null where the cell prints none), `grants` and
    `troopTables`. A grant is parsed from the Followers Gained cell by a
    structural grammar (dice, an optional multiplier, a level or a level range,
    a noun); a range sets `levelDie` and a single level sets `level`. The
    noun's last word names the kind, or is the row's own class word for a
    companion, plural allowed. A clause outside the grammar is reported at
    import and yields no grant. `troopTables` is every troop group whose
    heading names the class, whole words only, and is empty for a row with no
    troop grant.
  - `troopTypeTables`: `tables` holds each group's bands under `troops1`,
    `troops2`… in print order across both pages, `labels` its heading as the
    import read it. A heading too long for its column is rejoined from the label
    and type cells.
  - `companionLevel`: `rows`, the level bands the companion roll prints, kept
    while they run on from 1.
  - `followerLoyalty`: `fanatic.classes`, the lowercased labels of the rows
    whose special rules cell carries the followers' loyalty-and-morale clause.
    The class grid is the source and not the prose, which names fewer classes
    (DECISIONS, 2026-11-28).

The dice are never stored. Each troop table's die and the companion roll's die
are the one die its own bands reach (lib `bandDie`), read at roll time, and the
card names it.

**The class prompt** has a class select and a Troop table select below it, each
inside its own label. The troop select lists "No type rolled" first and then
every table the import read, in print order, under its imported heading; it
stands on the chosen class's first linked table, and again on each change of
class (`troopTableChoice`). A class that grants no troops stands on no type with
the select disabled and its reason shown. Every seat sees the same options; on
a Player's seat the tables the class does not link stand disabled, and so does
"No type rolled" where the class links one (`troopTablesOpen`; DECISIONS,
2026-11-28). A Judge picks any table or none. The card's platoon types carry a
tooltip naming the table's heading and its page (`troopTablesCite`);
apprentices and troops show the level their row printed (`knownLevel`), or
none, with a tooltip naming the class grid's page (`classGridCite`).

Without the arrival level, or without any of the four tables, the dialog
returns at once: no dialog, no notification, no card. A grant whose table printed
no level is shown without one: `knownLevel` answers null for anything but a
whole number of zero or more, the troop line then reads without a level, and a
companion line lists only the levels that were printed.

With the tables present, `rules/followers.mjs` `followerGate` decides what stands
between a seat and the class prompt. Below the arrival level, or with no
stronghold found, a Player is warned (the level first) and stopped before the
prompt; a Judge hears every notice that applies and the prompt opens.
