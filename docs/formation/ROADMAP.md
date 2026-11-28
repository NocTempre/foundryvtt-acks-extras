# Formation — not built

Re-issued 2026-11-14.

What the formation feature does not do yet: the rules it does not automate, the
mapping system's remainder, the wilderness and settlement gaps, the printed
values still in its code, and what the party sheet leaves. How it works now is
[MODEL.md](MODEL.md); the rulings are [DECISIONS.md](DECISIONS.md); the fog
architecture is [FOG.md](FOG.md).

Legend: 🟡 partial or assisted · 🔧 needs development

---

## 1. Rules not yet automated

| Rule | Status | What is missing |
|---|---|---|
| Running fatigue, winded from running | 🔧 | Only the winded state from missed rest is automated. Per-round running fatigue (a Paralysis save after a CON-adjusted number of rounds, Endurance's allowance) is a combat-scale rule: it needs a combat-round hook and the save automation. Low priority; fights rarely last that long. |
| Corridor-width formation (RR ch. 6, Marching and Mapping) | 🟡 | The party marches as a column and squeezes where a wall shuts a file out (MODEL "The column"). What remains is a per-formation toggle to march unsqueezed. |
| Mapping proficiency's secret error-detection throw | 🔧 | A Judge-only party check, `kw:mapping`: rolled for a mapper who can work and holds the proficiency, when the map and the ground disagree. One more Judge-only entry in `PARTY_CHECKS` (`party-rolls.mjs`), resolved as the other party checks are (MODEL, "The party check's throw"), with the result shown to the Judge alone. What the proficiency changes today is read by the mapping verdict (MODEL, "Mapping"). |
| Earshot and noise | 🟡 | Left to the Judge's adjudication; nothing automates it. |
| Wandering monsters: number appearing and reaction adjusted by the dungeon and monster level difference | 🟡 | The Encounter Zone carries the dungeon level, a table carries a monster level (`encounter-scaling.mjs` `LEVEL_FLAG`), and a Judge-only card states the multiplier and rolls the reaction (MODEL "Turn tick"). Nothing scales unless both levels are set. Not built: the importer half, the by-level tables and the dungeon-level matrix of the Judges Journal registered so the materializer stamps each level table with `LEVEL_FLAG` and a matrix shifts with no typing. The rate itself is in §6a. |
| Surprise in the encounter procedure | 🔧 | The party's surprise roll against the monster, with light-source penalties and the noise interaction. The proficiency bonuses that modify it are read; the procedure they modify is not automated (core's Surprise Matrix stands, and detection states guide it). The reaction half belongs to the influence feature. |
| Spelunking, squeezing, swimming, jumping | 🔧 | Obstacles, swimming and jumping are derivations published on `api.formation` (`obstacles`, `swimming`, `jumping`), each with a committed suite. Squeezing is `squeezing.mjs` and `crossing-logic.mjs`. Obstacles, jumping, swimming and squeezing have a surface, the Dungeon tab's crossing (MODEL, "The crossing" and "The squeezer"). The procedure the derivations leave out, and the Spelunking grid rows they do not read, are open in the wip plan's §4 until each lands (`wip/20261116-dungeon-closeout-plan.md`). |
| Sequence of play, steps 2 to 4 | 🟡 | Stationary actions, traps and deliberate encounters are Judge-driven with helpers. |
| Strenuous ancillary activity per delve hour (RR p. 21) | 🟡 | The wilderness day board carries an ancillary budget; the delve does not model it. |

## 2. The mapping system

Still unbuilt, in likely order:

- **Auto-suggest anchoring.** Pixel-test the party's position against a held
  Map item's bitmap and offer the anchor (anchoring stays the Judge's call).
- **Bake-Regions-to-bitmap** for partially revealed merchant maps.
- **An optional `_unionizeSharedExploration` override** so anchored items
  survive core fog resets.

## 3. Other open work

7. **Wilderness mode: per-kind road refinement.** The road table is read from
   the Rulebook; the Judges Journal's per-kind road refinement does not
   replace it yet. An importer recipe and a binding read are owed.
11. **An unlinked member inside the party token is read from the world actor
   in everything but hit points and death.** Their items, effects, rolls,
   lights, rations and experience all go through `getMemberActor`, which
   returns the world actor, and a stash has no document to write to. Reading
   them from the stash needs an actor built from it, and a write path that
   lands in the stash, as `adjustStashedHp` does for hit points (MODEL, "Data
   flow"; DECISIONS 2026-09-23).
12. **Experience from treasure.** The Rewards window divides a pot's treasure
   (MODEL, "Dividing the rewards") and takes an experience total typed by hand.
   Not built: the experience a party earns for the treasure it recovers (RR
   ch. 6, "Experience from Treasure"), which would add a From treasure field to the
   Experience section beside the typed total. The chapter prints a rate and a
   minimum worth for it; no recipe imports either, so both would be imported and
   Judge-editable first, and the field blank until then.

13. **A member identity of its own for every unlinked member.** Only a
   summon member takes a minted `actorId` (DECISIONS, 2026-11-16). Two
   unlinked tokens of one world actor added by hand still collide on that
   actor's id: the second is refused. Giving every unlinked member a minted id
   changes the records of parties that already exist, so it waits for a
   migration plan.
14. **A summon is gathered by every connected GM client.** `gatherSummons`
   (`scripts/formation/membership.mjs`) runs where `game.user.isGM`, and its
   claim set and queue are per client, so two GM seats connected at once may
   both stash the same placed creature. Not seen live; a gate on the active
   GM (`game.users.activeGM`) closes it. In the same path, `recallMembers`
   re-stashes a summon at 0 hit points when the synthetic actor's
   `updateActor` never fired; nothing ends it there.

## 4. Land travel: not built

| Rule | State | Note |
|---|---|---|
| Hex-click tool and a Region overlay for the stock | not built | The Wilderness tab's Points of interest section is the surface, and a Region per hex was rejected (DECISIONS 2026-10-09, *A hex's stock lives on its map*). |
| Climate by terrain | not built | The monster sub-tables stay a terrain pick (DECISIONS 2026-10-09, *Climate does not pick the monster sub-table*). |
| `lost.mjs` `hexKey` is the same function as `battlemap/terrain-paint.mjs` `hexKeyOf` | refactor | Behaviour is identical; one key, one owner. |
| Carrying the stock into a promoted place's notes | not built | |
| Substituting only a share of the lairs | not built | `substitute` rolls every lair on the bands, which is the page's own worked example; a cap on the share is the Judge's by hand. |
| Moonlight on the card; measuring along waypoints; two journeying parties on one clock; voyages | not built | Named out of scope by the movement ruling (DECISIONS 2026-10-09, *A drag on a journey spends miles*). |
| The navigation throw at the halt after an evasion | not built | The rules price it apart from the day's throw. The Judge throws it by hand with the Judge tab's Throw now, which also counts as the day's throw (DECISIONS 2026-10-16). |
| A calendar reminder that a hex's stock is old | not built | `hexStockView`'s `stockedAgo`, the age the Points of interest block says, is the reading it starts from. A restock stays the Judge's gesture, with its confirm (DECISIONS 2026-10-16). |
| The day's claim across two GM clients | not built | `claimNavigationDay` locks on its own client, so two GM clients each stepping the party in one day can each throw once; one active GM is the premise (MODEL "The navigation throw"). A claim written to the setting and compared on read-back is the shape. |
| The plate's crop off a background that does not fill the scene | not built | `paintPlate` crops the scene's background as if it filled `sceneRect`; a background placed, scaled or tiled off it draws the wrong ground under the cell. The level's background placement is the input the crop lacks. |
| The faked reveal when the active GM is viewing another scene | not built | A drag walks the truth from the active GM's client and paints the reveal only where that client has the scene's fog texture drawn (`canFake`); a drag made while it views another scene records the faked hexes and paints none until the next walk made with the scene viewed. A paint routed to a client viewing the scene, or deferred to its next view, is the fix. |
| Sea encounters | not built | The sea voyage encounter tables (Judges Journal ch. 2, the sea civilized and sea monster grids and their nautical follow-ups) have no recipe, no binding and no pick: `ENCOUNTER_TERRAINS` holds no sea entry, so the chain cannot be stood at sea, and the treasure-by-terrain lookup's ocean row is read by nothing. Voyages themselves are out of scope above; the tables are the import half, which ships first (TOOLCHAIN §10e). |
| Encounters while asleep | not built | `slumbering` (`lib/conditions.mjs`) applied to a party met asleep and lifted by the insert's three endings (*Wilderness Expeditions I*). |
| Who saw whom after dark | not built | The encounter card's sight lines read the daylight figure at every hour (`postEncounterCard`), because the three night lights need a moon that nothing in the world declares. A party met at night is told it saw, or was seen, by daylight. A lunar source, or a Judge's per-encounter light pick, is the missing input. |
| A hazard's trap equivalent | printed, not placed | The card prints the row's `trap` beside the hazard; placing the equivalent trap on a battlemap is the Judge's (DECISIONS 2026-10-09, *The insert pages' rules ship with the major*). |
| Visibility of terrain and of a fire | partial | `visibilityMax` scales the imported light figure by the formation-size ladder; the insert's two rows that are not formations have no consumer, and raising the distance by elevation is the Judge's (*Wilderness Expeditions I*). |

### The settlement

| Not built | What it is |
|---|---|
| A city list routing several bands | The map states a single stretch and the district a single special list (MODEL "A city list can hand its roll to the quarter"). A list with several routed bands, each to its own sub-table (JJ ch. 7 Step 7), wants the band to become a list of `{from, to, table}` on the map, and the world's own imported list to take one as well. Core RollTable nesting still covers static routing. |
| The rest of JJ ch. 7 Step 5 | A settlement's dynamic buildings and the per-shop availability fractions are printed figures with no register yet; the place a point of interest is has the `market` subtree to receive them when they arrive. |
| A quarter left and re-entered is asked again | `applyHunt` asks once per quarter (`huntRegion`), so a turn on a building's map with no district clears `huntedBy` and keeps `wanted`, and walking back out into the quarter asks it again: a hunter the Judge unticked marks the party hunted once more. A city's buildings are their own maps (DECISIONS 2026-10-28, "A city's buildings are the city"), so this happens at every door. It needs a ruling: the quarter's ask remembered across a building, or a building's map read as the quarter it stands in. |

## 5. Rulings taken 2026-08-29: what remains

| Work | State |
|---|---|
| Route tax: a path's own encounter profile | not built. `routeCost` reports the tax apart from the speed multiplier; the path's encounter profile is not modelled. |

## 6a. What else in formation still holds printed values

A printed value here is imported or dropped under the trap-figures entry in
DECISIONS; a row that names a ruling still open says so. The structure/content
line is a reviewer's call by design (`.claude/rules/ip-doctrine.md`). Roughly
worst first:

| Where | What | Note |
|---|---|---|
| `trap-rules.mjs` `CRUDE` | the crude-trap modifiers (find, remove, attack, save) | Printed in the Judges Journal's trap chapter and no recipe reads them yet. The reaches, the trigger die and band, the botch bands, the methodical bonus and the pit's dice are imported (DECISIONS 2026-11-13). |
| `formation-model.mjs`, `formation-view.mjs`, `deployment.mjs` | the combat-speed ratio | The exploration-speed bands are read off the system's own movement calculation (`lib/capacity.mjs` `explorationSpeedBearing`), and the blinded share is imported (`blindedSpeedShare`); the combat ratio is not. |
| `travel.mjs` `rollLandNavigation`, `navigation-card.mjs` | the natural result on which a navigation throw fails whatever the bonus | `navigationProse` reads only the competence bonuses; the failure band needs a window on the same page and a binding read. |
| `weather.mjs` `frontShift` | the size of a front's drift and the natural results it exempts | The weather recipe holds no fronts window; it needs a new recipe row and a binding. |
| `provision-day.mjs` `weatherToll` | the fatigue a failed heat throw adds | `heatProse` is read whole for the armour threshold and never for this count. |
| `deployment.mjs` leash, `lang` `app.leashed` | how far a detached member may range ahead of the party | No printed rule found for it (RR ch. 6); a house limit, so removal is a behaviour ruling. The `detachHint` string does not state it, but MODEL and the guide do. |
| `encounter-zone.mjs`, `district-zone.mjs` | the schema's `max` on the encounter target and throw-count fields | The die the target is thrown on, written into a field bound. The delve die is imported; the bound needs the same reading. |
| `constants.mjs` `ROLE_GEAR` | the parchment fallback's cost | A printed price in the fallback item's data. |
| `encounter-scaling.mjs` | the number-appearing rate per level step | Pass them in, as `jumping.mjs` takes its figures. |

Ruled STRUCTURAL and not to be stripped: see DECISIONS, "Three printed figures
leave the module; the rest are inventoried" (2026-09-02).

## Other open rows

- **The crossing rules, parked 2026-11-19 (close-out batch 3).** The owner
  parked them out of the minor: "Just park the dungeoneering too. That will
  be next week". Four slices remain:
  - **S26:** one owner, the proficiency's own imported row, for the Swimming,
    Acrobatics, Cat Burglary and Contortionism terms, and the landing save's
    bonus.
  - **S20:** the Spelunking grid's fall exemption.
  - **S24:** Mountaineering's kit, its party cap, the leader's throw and the
    assisting mountaineer.
  - **S25:** the balance save when a member on a ledge is damaged.

  The architect's S26 ruling, the S20/S24/S25 briefs and the slice order are
  in the dungeon close-out plan, §19 (`wip/20261116-dungeon-closeout-plan.md`).
  The three boards (MtnJudge, MtnPlayer, Balance) are approved, in the
  crossing canvas's "Batch 3" row. The owner's answers to OQ-A, OQ-B and OQ-C
  are in DECISIONS 2026-11-19, "The crossing rules' three owner answers".
- **The crossing panel's target tooltip names no throw page.**
  `crossing.mjs` builds the climb target's source itself, without the `cite`
  that `resolveCheck` now carries (T-0683, `8b285f48`). A climb figure's
  tooltip therefore ends on the Spelunking page and never on the page of the
  skill that supplied the figure. It is built with S20 and S24 (plan §19).
- **What close-out batch 2 left for next week.** The owner, relayed:
  "anything left on batch 2 is moved to next week with batch 3... Close out
  what's in flight." Batch 2 landed and walked (plan §20). What is left:
  - **A Judge's Lock past a hard trap refusal (T-0686).** `lockForJudge`
    treats every `trap:<reason>` as soft, since `HARD_REASONS` lists none, so
    a Judge can lock a Trapbreaking row on a trap already disarmed, spent,
    unfound or missing; the entry is written and resolves refused. The trap
    reasons outside `SOFT_REFUSALS` join the hard set.
  - **A trap thing's plan label (T-0687).** `turn-plan.mjs` `optionLabel`
    names every kind but a wall as a trap area; a thing takes its place's
    name, as the Trapbreaking dialog's `traps.targetThing` gives it.
  - **The guide's Trapbreaking shot (T-0688).** It shows the dialog before
    the rework; reshot from a user-produced party at the next release.
  - **Walk steps not yet driven** (TESTING step 8, `formation-trapbreak`):
    deleting the trap thing, the floor and blank-figure variants of the
    figures, Re-arm and the type size, step 11's canvas markers, closing the
    question, and the turn plan clause.

- **The night, and what a night restores.** The night's fatigue and
  armoured-sleep clocks are built (`lib/fatigue.mjs`, `formation/rest.mjs`).
  Missing, cut into slices (T-0051, re-cut 2026-11-28):
  - *A rest prompt in the dungeon* (`topic/rest-recovery`, `implementer` after
    a design board): when the turn count reaches the imported rest interval,
    each seat owning a member and the Judge get a prompt whose Rest locks Rest
    for that seat's members through the plan relay. No held-open poll is
    needed: lib `executeAsUser` and the turn plan's Rest already collect per
    member. Needs first: the owner's pick between this, one seat's Rest
    resting the whole party, or no prompt (the warning and the plan's Rest
    standing). The re-cut picks the per-seat prompt.
  - *The night refreshes castings* (`topic/rest-recovery`, `implementer`): one
    owner in `classes/casting.mjs` clears the tradition pool and the system's
    per-spell counts (today `restPools` clears only the pool, and only the
    casting strip's bed calls it), called by `runRestNight` for each restful
    body and by the bed, at most once a day (RR ch. 5); a Player's second
    press blocked, a Judge's warned. Only a journey has a night
    (`runRestNight` is called by `closeDay` alone).
  - *A day of rest restores hit points* (`topic/rest-recovery`, `implementer`
    for the recipe, then the consumer): RR ch. 6 Healing's die is not
    imported; a blank die heals nothing.
  - *The camp night* (`topic/camp-night`, `architect` first): Make camp
    deploys the members, sleepers carry the system's slumbering, Break camp
    recalls them. Needs first: the owner's answer on who is slumbering when an
    encounter comes (everyone from Make camp with the Judge lifting it from
    whoever was awake; a per-member Awake mark set by its owner; or nothing at
    camp, the Judge applying it at the encounter) and whether a dungeon gets a
    camp night. The re-cut picks everyone from Make camp, journeys and city
    stays only. ACKS II has no watch
  procedure (standing watch is an activity, not a throw, and the Surprise
  Matrix takes no watch input), so a watch roster would be invention and is not
  planned. Every hour count and healing die is a printed value: the importer
  recipes ship first and this degrades by refusing to adjudicate, never by
  defaulting. `survival.mjs`'s `naturalHealing` forbid has no consumer until
  the day's healing exists.
- **One owner for chat visibility.** `lib/roll-audience.mjs` `postToJudges`
  covers the card meant for the Judges alone. The public/private split of a
  card is still its own in `initiative-card`, `surprise-card` and
  `influence-app`. Wants one `lib/` helper taking an explicit policy (`secret`,
  `declared`: a public notice naming the actor plus a whispered result, or
  `public`) absorbing all of them. **Traps take `secret` explicitly**, stated in
  the helper's own docstring: a trap crossing has no declaration, and
  announcing that the party checked is the leak the 2026-08-18 secrecy ruling
  exists to prevent.
- **The party's position is its centre, not its corner.** `clock.lastPosition`,
  the trap check's `from`/`to`, the halt's back-out and the scouts' leash all
  pass the party token's top-left corner around, so a change to the token's
  size moves the coordinate everything measures from. The module holds the
  token to one cell unless its footprint is locked or a Judge's resize stands
  (`scene-sync.mjs` `partySizeTarget`). `syncPartyTokenSize`
  re-baselines the clock after each resize; a centre-based position would make
  that unnecessary and would stop a frontage edit from reading as a step. It is
  a change to the trap geometry, not to the clock: `trap-zone.mjs` converts
  corner to centre and back at three seams that would collapse. The journey's
  miles (`journeyMilesBetween`) measure the same corner, so the same change
  moves that seam too.
- **A sunrise the book supplies.** The dark's bounds are two world settings
  standing at the day's quarter points (DECISIONS 2026-09-30, "The city's hour
  follows the world clock"). A season table that printed sunrise and sunset
  would arrive through the importer and write those two settings by season;
  no page this feature reads prints one.
- **The door window's book picture.** The window's frame shows the game-icons-net door glyph.
  The picture the owner approved is the banded, riveted door at the right edge of
  the portal picture on RR p. 261 (PDF page index 262, a tall strip right of the
  portal and below the ivy, x 526-566, y 330-470 in PDF points, well above the
  page foot). The importer cuts art for an actor (a cookbook entry's `art` box) and
  for a scene (a recipe's `crop`) only, and has no register a window of another
  kind reads, so the row waits on a free-standing picture register: a row naming
  page and box, the importer cutting and uploading it, the frame reading its path.
- **The trap tools on the Walls scene control.** They read the seat's role. Foundry refuses a wall's edit to a
  player, so ownership changes nothing on any seat; the row is the role read's removal alone. 1 surface,
  2 role reads.

## Scoped effects for ability matching

The ability bridge does not yet wrap the lib's `scopeApplies` or
`nonStackingGroups` (`ability-bridge.mjs`). `scopeApplies` answers when a
modifier applies. When the bridge wraps it, `undetermined` is not `false`: an unsettled scope
surfaces as a manual toggle rather than silently dropping the bonus.
`nonStackingGroups` stays unnecessary while every capability here is consumed
as a boolean.

## The party sheet: what the frame leaves

The frame's later phases are `wip/20261014-party-sheet-redesign.md` §7 until
each one lands.

| Not built | What it is | What it needs first |
|---|---|---|
| The Camp tab | the Camp tab, gold, while camp time is on; needs the camp-time state | the camp-time state (the redesign's phase 4). Until then camp is a section of the Wilderness tab and End day stays at that tab's head. |
| The city's stay bar | The City band's bar reads the turns since the last rest, as the Dungeon's does; the redesign's city bar fills with the days credited to a stay. | a figure for the bar to fill against: the board credits days (`creditHoledUpDays`) but keeps no stay's length. |
| The light cell's press | The light figure opens the Kit tab in every mode; the design canvas names the clock as that cell's press. | a ruling between the two, and a clock control for the press to reach. |
| Tweaks' other contents | Tweaks holds the encounter table alone. | what else a party's tweak could hold. |
| The day-declared chip | The canvas draws a gold chip while the day is declared. | a stored state: `travel.day.declared` is a submit marker and is never kept. |
| A window height the user set | The sheet opens at its content's height (`height: "auto"`, the character sheet's opening), and core re-fits an auto-height window to its content on every render and tab change, so a window the Judge shortened springs back at the next field change. | a ruling: a numeric opening height at the type scale, re-fit only when the panel folds, or a height remembered per user beside the panel flag. |
| The arrival on another scene | Placing the party token on a new scene re-reads the map (`refreshCountryOn`) but leaves `travel.hex` as the old scene's, so the first drag counts a crossing against an offset from elsewhere; on the module-created path the refresh can run before the token's linkage is written and pass the party over until it moves. A halt's or a resize's move, which the token hook passes over, re-reads nothing. | the arrival seating the hex as a drag does (`seatJourneyHex`), once the linkage is written; a ruling on which passed-over moves are moves. |
| The cadence carry across territories | `day.cadenceCarry` banks miles under one territory's cadence and spends them under the next's unscaled, and a grid step leaves a miles carry to fire later. | a ruling: rescale the carry at the border, or clear it. |
| The strip's next-hex line | The design names the hex ahead of the party on the strip; nothing in the record says which way the party is heading. Under unknown country it would hide with the hex label. | a heading the party walks: the token's rotation, or the Judge's word. |
| A carrying rule on another seat | A seat that does not own a member reads their borne weight (MODEL "Conveyance"), so a member a harness, a bundle or a shield variant lightens can read a tier slower there than on the Judge's seat. | the equipment feature's correction reachable from a seat core gave no figure, without formation importing a sheet's module. |
| A free carrier across parties | A carrier nobody rides goes to whichever of its player's parties meets a dawn first (DECISIONS 2026-10-31, "What carries a member is arranged"). | a test on party membership, or the owner's word that ruling 2a stands as read. |
| The redesign's later phases | measure on the Judge's tab (phase 2; the rest of it is built, MODEL "The country", "The plate", "Lost" and "The navigation throw"); the day's boxes and their confirm, camp time's night rows, Make camp and Break camp (phase 4); the train's groups, with the owner's needs for a player's own (phase 5, the plan's §4f); the sightings feed's flags, reveal and count badges (phase 6); combat and night as gold states, and the Dungeon tab's own lights and spells sections (unscheduled). | each phase's own build. |

## Combat: a fight that is over

A party whose fight is over reforms at its next move, deploy or Form Up
(DECISIONS, "A fight no combat holds a body of is over" and "Form Up reforms
a fight that is over").

| Not built | What it is | What it needs first |
|---|---|---|
| The record read before the next move | Until that move, deploy or Form Up, the party still reads "in combat": the sheet's warning and its detach, a relayed leave-behind and the map session refuse. | a ruling: each reader asks whether the party is fighting, or reforms first. |

## The marching column

| Not built | What it is | What it needs first |
|---|---|---|
| The trail with no GM online | The trail is written by the primary GM, so a party moved while no GM is seated keeps the trail of its last GM-seen step and reads straight behind the head after a reload. | a writer other than the primary GM that is still one writer, or a ruling that a straight column is enough there. |

## A copy of the party token on another scene

| Not built | What it is | What it needs first |
|---|---|---|
| The scene's travel system taken from the linked token only | The `createToken` hook adopts the scene's travel system for any flagged party token it creates, so a flagged copy pasted onto another scene can switch the party's travel mode from a scene the party is not on. The token the party is about to be linked to (a new party token, a teleport's replacement) is also created flagged before the record names it, which is why the hook is not gated on the linkage yet. | a test that tells a copy from a token about to be linked, such as a teleport's `replacements` option. |

## The turn plan

Magic's cast, location's harvest and identification, and the abilities'
generic throw register later slices on the turn plan (MODEL, "The turn plan").
An activity's `length` is per activity, so a slice with round and timed
options registers two keys (T-0487, re-cut 2026-11-28):

- *Magic's cast* (`topic/turn-plan-cast`, `architect` then `implementer`, with
  a design board for the target pick): `castRound` and `castTimed`, options
  from lib `castableSpells`, length from the spell's casting time
  (`cast-moment.mjs`), resolved through the real cast seam so a cancelled
  entry spends nothing. Open for the architect: whether the choices are made
  at lock or at resolution (Trapbreaking asks the locker through
  `executeAsUser`); how a member inside the party token becomes a target (the
  cast reads canvas targets, and a stashed member has none); what a cast
  writes to an unlinked stashed member beyond hit points. No importer writes a
  spell's casting time.
- *Harvest, identification and storage*: scene-search's (its ROADMAP, S7b).
- *The generic ability throw* (`topic/turn-plan-throw`, `implementer`):
  `abilityThrowRound` and `abilityThrow` over the held abilities' rolls that
  carry a duration (abilities MODEL, the roll's time taken); a registration
  gains an optional `covers` list so a roll formation or scene-search already
  offers is left out.

| Not built | What it is | What it needs first |
|---|---|---|
| Key and lockpicking at a door | RR ch. 6 names using a key and picking a lock, hasty and methodical, among the turn's activities. The formation has no door-lock procedure: the door helper bashes, batters and spikes, and a container's pick belongs to the equipment feature. | a door-lock resolution (which door, the lockpicking throw through the abilities, what a key is) and the owner's word that the formation owns it. |
| Battering as a plan choice | Registered with no length. The time is the picked door row's, imported (`doors.mjs` `batterPlan`), but a plan entry names no door, so the choice cannot lock, and its resolve has no door to open. | A door option per door within reach. |
| A door within reach | Bashing in the plan is the party's Dungeonbashing check, as the party check rolls it; no door is named, so the Judge opens the door by hand. | a reader of the doors within reach of the party, like `knownPlacementsNear` for traps, that never lists a secret door to a player. |
| The wiggle's Contortionism term | A holder's wiggle back is core's Paralysis save, and the ability's situational modifier is applied to it on no seat (the crossing never applies the specification, and a relayed press skips core's dialog), so the tooltip says nothing of it. The squeeze and the push already carry the imported figure. | The granted-modifier read for the Contortionism term (the `party-rolls.mjs` resolver row above, slice S26), then the wiggle takes it once and its tooltip lists it. |
| Non-living creatures and drowning | A monster with no swim speed throws against its carried load whether or not it breathes; the page says a creature that does not live cannot drown, and no lib reader says which creatures live. | A lib "living" reader over the monster's type and traits, then the swim row reading it so a non-living creature has no throw and is never marked drowning. Nothing is automatic until then: the Judge declines the press. |
| A swimmer's arrival | A swim crossing has no Across state and no control that carries a swimmer to the far bank: whether and when a member arrives is the Judge's call, and a haul brings a drowning member to the surface only. | A ruling on what arrival means (the distance swum against the crossing's length, a round count), then a state and a control for it. |
| A climb begun in a fight | No time accrues and none is billed while the party is in a fight, so a stretch thrown in one is never timed afterward | A rule for a crossing that spans a fight's end (time the stretches it covered, or begin the count at the fight's end) |
| A token drag after a crossing bills twice | A crossing bills its rounds from the clock's baseline and a drag of the party token bills its own distance, so a party that climbs and then moves is charged for both ways | A ruling on whether a crossing's ground is the drag's (the baseline moving with the crossing) |
| Swim and squeeze rounds, the time of a fall | A swim, a squeeze, a jump and a fall spend no rounds: the page prints no rate for them that the module reads | An import and a ruling for each, then the biller reading them |
| A stalled member's re-throw | A miss that covers no ground stalls the member and nothing throws it again unless the Judge presses the row. That rested on no printed bound; with the miss's duration billed the stalled stretch has a cost | An owner ruling on whether a stalled member throws again, and the bound if so |
| Pace on a hanging jumper's climb up | A climb up from a jump's edge reads the climb rows' figure and takes no pick | the climb up's row carrying the member's pace |
| Running in the water, later effects | The Movement pick (Combat or Running) reads the member's pace and refuses a run to a member a condition bars from it. The crossing writes nothing for what running costs afterwards: no fatigue, no winded condition. | The running-fatigue row in §1 needs a combat-round hook and the save automation; the swim row then reads its result. |
