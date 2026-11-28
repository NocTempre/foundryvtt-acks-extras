# Formation — Architecture

The exploration feature: marching order, the party token, dungeon turns, light
and fog. ApplicationV2 + HandlebarsApplicationMixin, Foundry v14, `acks` system.

## Libraries

Rather than recreate core infrastructure, the module leans on community libraries instead of hand-rolled equivalents.

**Required** (`relationships.requires` on the module as a whole) — this feature cannot run without them:

- **libWrapper** — wraps the ruler classes' `_getWaypointLabelContext` (`measure-fuzz.mjs`) so it composes with other ruler modules instead of clobbering the class.
- **socketlib** — all cross-client messaging, through the module-wide transport in `scripts/lib/sockets.mjs`: named handlers with GM routing for player action requests and fog reloads. There is one socketlib registration and one channel (`module.acks-extras`) for the whole module; the feature owns handler names, not a socket.

**Recommended** (`relationships.recommends`) — optional, degrades gracefully:

- **simple-timekeeping** — a front-end for the world clock, calendar, and scene-darkness sync. Dungeon turns feed it through the standard `game.time.advance` contract, so it needs no integration code: with it installed you get the calendar UI and time-of-day darkness; without it, turns still advance core world time and the module is unaffected. The module only *reads* scene darkness (`isPartyInDark`), never writes it, so the two never fight over darkness.

### Monster senses & movement

The Full Monster Sheet (the monsters feature) stores a creature's real vision modes, special senses, and multi-row Speed table, so a monster party member's dark sight and exploration pace come from its stat block rather than human defaults. `scripts/formation/monster-traits.mjs` reads that structured data raw from `flags["acks-extras"].extras` rather than through the monsters API, so it stays independent of feature load order.

For monsters carrying a stat block, `canSeeInDark` and `explorationSpeedOf` defer to `monster-traits.mjs` instead of the generic heuristics; without one, actors fall back to ability/effect name matching and the system encumbrance speed.

- **Dark operation** is authoritative from `extras.vision` + `extras.otherSenses`. Only modes that function in *total* darkness count: **Lightless Vision** and **Blind** navigation, plus **Echolocation** and the **Mechanoreception** senses (their "sight" reads as dim light). **Night Vision is excluded** — it upgrades dim light but fails in total dark, the exact human assumption this fixes. Acute hearing/olfaction/vision only aid surprise and never defeat darkness.
- **Exploration speed** is the *running* value of the creature's land Speed row (ACKS records speed as `[combat] / [exploration = running]`); a purely aquatic/aerial creature falls back to its primary row. A member who cannot see in the dark is blinded and slows the party by the speed share the conditions table holds for Blinded (`blindedSpeedShare` in `formation-model.mjs`, read through `lib/conditions.mjs` `speedMath`), unless one of the dark senses above applies. With no share imported the pace is not reduced and the roster badge's tooltip is the page reference alone.

## Files

All paths are under `scripts/formation/` unless noted.

| File | Responsibility |
|---|---|
| `constants.mjs` | Roles and their kits, the light sources `lib/light.mjs` owns, and `formationValue`, the one read of the imported `formation` document (`restInterval`, `carriedBody`). |
| `judge-override.mjs` | What a GM giving a character something means: supply the gear, empty the hands. |
| `formation-model.mjs` | Formation records: storage (world setting `acks-extras.formations`), membership, party actor/token lifecycle, marching order, derived speeds. |
| `turn-engine.mjs` | Dungeon-turn tick: world time, lights, rest/winded, effect expiry, wandering-monster throws, rations, movement→turn conversion, chat cards. |
| `formation-view.mjs`, `formation-actions.mjs` | The party sheet's context (the strip, the travel and city sections, the members; the Judge's extras) and its action handlers (`SHARED_ACTIONS`). |
| `party-press.mjs` | The closed table of the presses a seat that owns a member makes on the party's clock and day (`PARTY_PRESSES`), what each refusal says (`PRESS_REFUSALS`), and `workTheCountry`, the one body of the Work the country press (§The player surface, "The party's own presses"). |
| `party-form.mjs` | The party sheet's record fields written the same way from every seat: the allow-list a seat that owns a member may write (`PARTY_FORM_PATHS`, `PARTY_FORM_SLOT`), `pickPartyForm` that strips every other path, and `applyPartyForm` that applies a submit and answers what the seat must say (§The player surface, "The party's form"). |
| `conveyance.mjs`, `movement-view.mjs` | What carries each member on a journey: the carriers they count, the fastest of them, the member's pin, the group's presses and their Undo, the dawn and the join; and what the sheet shows of it (§Conveyance). |
| `membership.mjs` | Who stands in a party as a player decides it: what may march, why a request is refused, the party a token joins, and the Order tab's list (§The player surface). |
| `frame-view.mjs` | The party sheet's frame, decided offline: the parts and tabs a seat gets, the band's bar, every rail cell with its reading and its press, the reading column, the Key, each tab's head (§The frame). |
| `party-actor.mjs` | The `acks-extras.party` Actor sub-type (its one field, `description`) and its sheet: the parts, the band moved into the window header, the tab row and its chevron, the GM's member drop, and the refusal of a dropped item. |
| `zones.mjs` | Point-in-region geometry shared by every zone behavior: adapters over lib `regions.mjs` (core's `testPoint`, `polygonTree` and `area`; no shape math of its own), `findZone(formation, type)` and `zonesUnder(token, type)` answering by core's FOOTPRINT (`token.regions`: the stored position, size and Level, every cell of a token wider than one cell; no centre test), `zonesAt` for every zone over a point where no token stands, `regionArea`, `truePartyPoint` (the centre of `truePositionToken`, whose token `zonesUnder` is asked of), and `streetUnder(formation, board)` — the one reader of what the party is standing on. |
| `encounter-zone.mjs` | `acks-extras.encounterZone` RegionBehavior subtype (table UUID, the delve's cadence overrides, the zone's dungeon level, and the journey's cadence and End Day counts), `findEncounterZone` for the delve and `journeyZones` for the journey. |
| `zone-layers.mjs` | Pure: `polygonArea` and `composeZones`, overlapping zones composed field by field, smallest first. |
| `encounter-scaling.mjs` | The wrong-floor shift: `tableLevel` reads a table's `monsterLevel` flag, `shiftSources` names the tables a draw came from and the level each is compared at, `encounterShift` / `scaleNumber` do the arithmetic, `announceShift` posts the Judge-only card. Published as `api.formation.encounterScaling`. |
| `monster-level-row.mjs` | The writer of `monsterLevel`: a Monster level row in a RollTable sheet's Summary tab, drawn on any sheet that is editable for its seat (`app.isEditable`, so a table's owner and a Judge) and submitted by the sheet's own Save. |
| `district-zone.mjs` | `acks-extras.district` RegionBehavior subtype: a quarter's day and night cadence pairs, its own and its hunted encounter tables, and how it takes to strangers. |
| `district-find.mjs` | The district under the party and the district over a point — the readers that need no core class at load, re-exported by `district-zone.mjs`. |
| `hunt.mjs` | The factions feed onto the settlement board's `wanted`: who hunts the party in the quarter it stands in, applied once per quarter through `applyHunt`. |
| `district-tools.mjs` | The two Judge tools that make a district — mark the selected Regions, or enclose the selected walls. |
| `district-influence.mjs` | Carries a district's reaction figure into the influence roller over the `acksExtras.influenceModifiers` hook. |
| `trap-rules.mjs` | Traps as arithmetic, Foundry-free: probe order, who is caught, the disarm plan, botch bands, the repeat lock, pit damage. |
| `trap-zone.mjs` | `acks-extras.trapZone` RegionBehavior subtype, the placement abstraction over regions and walls, the crossing sequence, firing, and the Trapbreaking throws. |
| `trap-walls.mjs` | The trap layer on a wall, the Walls-layer tools, chaining selected walls into a region outline, path-crossing geometry, and drag-to-assign; the drop row on a wall's configuration sheet mounts for a seat `canTrapWall` allows. |
| `trap-markers.mjs` | Canvas markers showing each trap's state, staged: a Judge sees every trap, a player only what the party has found. |
| `trapbreak-app.mjs` | The Trapbreaking dialog — one window per party and character; who, which trap, which mode — open to Judges and to players whose character can make the throw. |
| `data/trap-data.mjs`, `trap-sheet.mjs` | The `acks-extras.trap` Item subtype holding a trap's definition, and its sheet. |
| `data/hazard-data.mjs`, `hazard-sheet.mjs`, `hazard-keys.mjs`, `hazard-logic.mjs` | The `acks-extras.hazard` Item subtype (§Obstacles and conditions on a place): its data model and sheet, the key list every reader shares, and `crossingSeed`. |
| `hazard-things.mjs`, `region-place-row.mjs`, `region-place-logic.mjs` | The `trap`, `obstacle` and `condition` kinds registered into lib's place things, and the Place row on core's Region window with the map drop. |
| `hazard-entry.mjs`, `hazard-entry-logic.mjs` | The Judges' hazard card a move posts for the places the party newly enters, and the Begin press that seeds a crossing from them. |
| `scene-sync.mjs` | Mapper-gated fog (`scene.fog.exploration`, original value stashed in a scene flag), the party token's size, and clearing a light the module wrote on it. Reconciled by the primary GM after every formation change (idempotent, compare-before-write). |
| `deployment.mjs` | Putting members on the map and gathering them back: the combat deploy, the deliberate detach, and the movement leash on a detached member. |
| `column.mjs` | Pure: the marching column (§The column) — where each body stands along the party token's trail, how a move changes the trail, and which scenes lay a column. |
| `column-trail.mjs` | The primary GM's write of the party token's trail (`flags.acks-extras.trail`), from the token's own update. |
| `column-light-logic.mjs`, `column-light.mjs` | The column's lights: which bearers shed light and from which cell (pure), and the client light sources that shine there, with `carriedLightPoints` for the Night Vision sweep. |
| `column-view.mjs` | The column drawn behind the party token on every client: a tinted square and a portrait per body, and the column's lights kept where the column is. |
| `party-roster.mjs` | Provides lib's `party-roster` contract (docs/lib/API.md): the parties, each member with the document an update reaches them through, and the write of a stashed unlinked member's hit points into their stash, plus `pace`, a member's pace were it to bear more weight (priced by the pace code in `formation-model.mjs`, called as it stands), and `ejectSummons` (contract v6): a cast's creatures whose control ended hostile leave the party (`ejectSummonMembers`, `formation-model.mjs`). A stashed one is stood on the party's scene as a hostile token beside the party token, with `KEEP_HIT_POINTS_OPTION`, and its row dropped after the token exists; a deployed one's row is dropped and its token left standing; with no party token on a scene, or a scene that refuses the token, the amended row stays. Only a member carrying a cast record (`isTemporaryAlly`) is ever taken. |
| `marching-templates.mjs` | Saved marching orders (world setting `acks-extras.marchingTemplates`): capturing an arrangement, reconciling it against the party as it now stands, and forming up. |
| `obstacles.mjs`, `swimming.mjs`, `jumping.mjs` | The chapter 6 obstacle derivations, published on `api.formation`. Deep water and chasms sit *beside* the Spelunking table rather than in it; each file's header says what it does not share with the others. |
| `announce.mjs` | One formation chat card (public, or whispered to the GMs). |
| `audit-roll.mjs` | The skill audit's whole-party roll: one ability, every member who holds it, one grouped card (§The audit roll). |
| `crossing.mjs`, `crossing-logic.mjs` | The crossing (§The crossing): the party actor's crossing flag, the seat's rows, the throw and its card, and the Dungeon tab section's view; the rows' refusals, a member's step and a fall's distance, Foundry-free. |
| `turn-plan.mjs`, `turn-plan-logic.mjs` | The turn plan (§The turn plan): the party actor's plan flag, the formation's registered activities, the lock and its relay, the column's view, the planned turn's resolution, and the move and fight that cancel it; the party's stops and the turn's order, Foundry-free. |
| `journey.mjs` | The journey's movement engine: the dispatcher on the movement seam, miles measured on any grid, the one record patch for trace and spend, the running world clock, `nextHex`, `spendSearchHour`, `hexContext`, and the two hooks `acksExtras.hexEntered` / `acksExtras.searchHourSpent`. |
| `march.mjs` | The march as arithmetic, Foundry-free: the day's budget in hours, the cadence by grid or by miles, a spend carried across drags, and whether the day is spent. |
| `hex-stock.mjs` | A hex's stock as arithmetic, Foundry-free: the stocking procedure, settled shares, substitution, per-formation finds, search credit, assessments and false counts. |
| `hex-stock-run.mjs` | The stock on the scene: the true hex, read/write/clear of the flag, the stocking dialog, the survey, making a point a place, the chat-card actions, and the "This hex" view. |
| `templates/formation/hex-stock-dialog.hbs` | The stocking dialog. |
| `country-keys.mjs` | The country's vocabularies, keys only (`TERRITORY_KEYS`, `FOLLOWING_KINDS`), in a leaf with no imports, so the battlemap's brush and reader and the travel engine name the same keys without importing one another; `travel.mjs` re-exports both. |
| `templates/formation/formation-country-card.hbs` | One reading of the country (§The country), the partial the Country and Sky sections draw their cards with. |
| `templates/formation/formation-country.hbs` | The Country section's body: the cards and the encounters line, or the one line of unknown country (§Lost). |
| `plate.mjs`, `templates/formation/formation-plate.hbs` | The plate: the pure geometry of the hex a party stands in, its painter, and the compass between two hexes; the partial every plate renders through (§The plate). |
| `navigation-card.mjs` | The day's navigation throw as a whispered card, the episode a failure opens, and the card's buttons (§The navigation throw). |
| `../lib/sockets.mjs` | Module-wide socketlib transport: one registration, one channel, a handler registry that throws on a duplicate name, and a pre-ready queue so handlers can register at import time. Not formation-owned. |
| `module.mjs` | Settings, hooks, scene-control button, `/formation` chat command, feature API. |

## Data flow

- **State** lives in one world setting (`formations`, keyed by id — see the shape documented at the top of `formation-model.mjs`). Only GM clients write it; the `updateSetting` hook re-renders the window on every client.
- **Every write goes through one private `commit(mutate)`**, which reads the ledger inside the save lock — the lock and the read are a single act, so no writer can hold a copy from before its turn in the queue. Four writers sit on it: `createFormation` **inserts** (the only insert, and it mints the id); `updateFormation` writes **only what its copy changed** since the model handed it out (`readAs`, `applyChanges`): a changed sub-record key by key, a list of `id`-keyed records element by element, any other changed list whole, and a removal or a key the ledger also gained since the read stands; so a patch that lands while the caller awaits keeps its value unless the copy changed the same field, and a copy its writer cloned has no read and is written whole (DECISIONS 2026-10-17, "A whole write carries only what its copy changed"). It **refuses a record the ledger no longer holds**, since a caller arriving with a record that was dissolved while it worked has a moot write, not an urgent one, and **keeps the ledger's party token**: the ledger's `sceneId` and `tokenId` stand over the copy's, and its `clock.lastPosition` too when they name another token than the copy did, so only a patch moves the party token (DECISIONS 2026-10-17); `patchFormation` re-reads one record and applies a targeted mutation, which is what a hook or any background writer uses so a concurrent field change is not overwritten and its own guards are decided against current reality; `patchFormations` is that patch over many records in one ledger write, skipping an id the ledger no longer holds and a record whose mutate returns `false`, and writing nothing when none changed (the day change settles every party through it).
- **The delve's printed figures** live in the `formation` ruledata document and are read through `formationValue` (`constants.mjs`): the turns an unrested party explores before it is winded (`restInterval`), a carried body's weight and the share of its kit hauled with it (`carriedBodyStone`, `carriedGearShare`), and the swimming throw's five (`swimWaterPenaltySteps`, the penalty sizes the page prints as an ordered list of positive sizes, which carries no price per water condition; `swimmingBonus`; `swimSpeedShare`; `sinkFeetPerStone`; `breathRounds`). The importer writes all eight from the Judge's own RR p. 271: [formation-binding.mjs](../../scripts/importer/formation-binding.mjs) reads each out of a short window of the page's prose, reads the water penalty sizes in printed order without consulting the conditions the sentence names, and leaves a key whose window did not read absent. A reader without its figure says less rather than inventing one: the clock counts turns and asks for no rest, a rescue load and a drowning read as unknown, and a swimming throw that needs a missing figure returns no target and names it in `unknown`. The water penalty is a setup pick, made by a seat that owns the party actor (§The crossing): `swimmingThrow` and `partySwim` take `penalty` (an imported step from `waterPenaltySteps()`, or a larger figure typed by hand, since the page leaves the end open) and `conditions` (keys of `WATER`: `cold`, `rough`, `fast`, ticked as the reason; calm is none ticked). The penalty is a size added to the target and needs no import, and the throw does not refuse a figure that is no step.
- **Jumping, the fall and the Spelunking table** arrive in the same document as three more tables, read from RR pp. 268, 270 and 271. `jumping` holds the leap's constant and floor, the jump's die, the feet a stone of encumbrance takes off, the run-up, the share a standing start keeps, a creature's baseline running speed and assumed Dexterity, the die a failed landing falls short by, the ceiling Acrobatics holds a raised score to (`acrobaticsDexCap`) and the bonus bands the leap takes at each score (`extendedDexBands`, rows `{min, max, mod}`; the leap reads the modifier of the raised score, from its band, from the system's table under the lowest band, and as unknown between or past them or with none imported). `fall` holds the die and the feet it is dealt per. `spelunking` holds the feet one throw covers and, per obstacle, the target an ordinary adventurer throws or `false` where none may try, whether the climber is helpless (`vulnerable`, a boolean, from the grid's helplessness row) and the botch band (`botchBand`, `{min, max}` of natural results, from the bracketed note on each grid's botched-throw row label, shared by that grid's three columns) and `progress`, per obstacle `{success, fail}`, the rate a climber moves at (RR p. 268): each is `{share, speed}`, `share` the ratio of a named speed (a cell that prints no fraction is the whole speed) and `speed` `combat` or `run`, the module's names for the member's combat and running speeds in feet per round. The success is read from the grid's success row (`spelunkingGrid`, a row claimed between the adventuring and botched-throw rows of each grid); the fail is read from the failed-throw row of `spelunkingOutcomeGrid`, where those cells wrap, and is present for the one obstacle whose failed-throw cell still moves the climber. A cell that names no speed, names two, or prints a figure other than one fraction decides nothing and is left out. `obstacles.mjs` `progressRate(kind, which)` reads it, `{share, speed}` or null until imported, and a Judge's override counts only as a share above zero of a named speed; the crossing reads it as a rope's rate and a miss's rate ("The rounds an obstacle spends"). `spelunkingOutcomes`, read from the same grids' failed-throw and botched-throw rows (RR p. 268, its own raw table `spelunkingOutcomeGrid`, the cells read over their wrapped lines), holds per obstacle `fail` and `botch`, each `{text, falls, advances?, rounds?}`: the cell's words, whether they name a fall, whether the outcome still covers ground and `rounds`, the duration the cell counts in rounds, present only where the cell prints a positive whole count right before a round noun (a count printed twice in agreeing forms reads, two that disagree decide nothing, a turn is not a round; `obstacleOutcome` passes it only as a positive integer, and the crossing does not spend it yet). The binding reads each figure from its own window (the Spelunking grids by row label and column), so a window that drifted costs that figure only; the jump's die is kept only where it is a single die, since the range a jump reports is that die's faces. `jumping.mjs` and `obstacles.mjs` keep the procedure: the order the conditions apply in, a jump reported as a range, the clamp at zero, who may try an obstacle, that a failure and a result inside the botch band each read their own outcome, that a fall ends the climber's attempt, and that a fixed rope makes a sheer face easy. Each reader answers null until its figure is imported: `obstacleVulnerable` null, and `botchBand` null, which reads no natural result as a botch so that the target alone decides the miss. A jump, leap or landing that rests on one carries it by name in `unknown`; an obstacle attempt for an ordinary adventurer reports `notImported` and rolls nothing, since the stretch and the target are both the table's, and the card lists the name with no reason. A missed throw whose outcome is not imported ends that climber's attempt, and the chat card prints "missed" in its place; an imported outcome prints its words, escaped, with a tooltip naming the page `citeOf` gives or the Judge's override, and no tooltip while nothing is imported.
- **Squeezing** arrives as five more keys of the same document, read from the Squeezing passage (RR ch. 6) by the `squeezingProse` recipe, one window per figure: `chokepointFeet` (the length a narrowing must be under to be a chokepoint), `contortionismBonus` (the magnitude Contortionism adds to the squeeze throw and to the push-forward throw; the wiggle-back save gets its bonus from the ability's own effect), `escapeFeet` (the distance a successful escape carries, read from the retreat and the push; one figure stands for both, so two windows that print different distances answer none) and `escapePenaltyStep` (the magnitude each failed escape adds to the next) and `squeezeBotchBand` (the top of the band of unmodified results, from the die's lowest, that leaves a squeezer stuck, read by `parseBandTop` as a trap's band is). `assembleSqueezing` parses each window apart, so a window that drifted costs that figure only, and a bonus or step of nothing is not read. A reader takes each through `formationValue`, which answers null until the figure is imported or a Judge's override sets it; with no band nothing botches. `squeezing.mjs` reads them ("The squeezer", below).
- **A proficient climber's faster paces** arrive as three more keys, one pair for each way of crossing: `climbPacePenalties` (a climb), `crawlPacePenalties` (a crawling traverse) and `balancePacePenalties` (a balancing traverse, narrow or precarious), read from RR pp. 269-270 by the `climbPaceProse`, `crawlPaceProse` and `balancePaceProse` recipes, one paragraph and so one page apiece, which keeps each pair's citation exact. Each value is `[faster, fastest]`: two positive magnitudes in the order the page prints them, the pace nearer the base one first. `parsePacePenalties` reads the sentence's two signed figures in printed order and answers null for a sentence with other than two, or a size of nothing; `assemblePacePenalties` parses each paragraph apart, so one that drifted costs its own pair only. A reader takes a pair through `formationValue`, which answers null until it is imported; a Judge's override replaces a whole pair. The same three paragraphs give the speed each pace moves at, as three more keys, `climbPaceRates`, `crawlPaceRates` and `balancePaceRates`, each `{normal, faster, fastest}` of `{share, speed}` (`speed` is `exploration`, `combat` or `run`, the module's names for a member's speeds, `PACE_SPEED_WORDS`; the list is apart from the progress cell's two). `faster` and `fastest` are read by `parsePaceRates` from each recipe's `pace` window: exactly two phrases, each a share and the one speed it is a share of, in printed order, the pace nearer the base one first; a phrase with no share, another count, a speed said outside a phrase, two penalties that collide, or two shares of one speed that fall, answers null. `normal` is the exploration-speed branch, read by `parsePaceBase` from the recipe's `base` window (its anchor holds no value; the window begins at the branch's own words), whole where no share is printed. `assemblePaceRates` parses each paragraph apart and leaves a member out that did not read. `climb-pace.mjs` `paceRates(kind)` answers the three, each `{share, speed}` or null, through the same grouping as the penalties (a rappel has none), and a Judge's override counts only as a share above zero of a speed in `PACE_SPEEDS`. The crossing reads them to time a press ("The rounds an obstacle spends").
- **Marching order** = order of `members[]`. Roles are per-member string arrays.
- **A member who stands publicly hostile is warned of, and nothing more.** The sheet's warning strip (`buildWarnings`, `publiclyHostileMembers`, `formation-view.mjs`) names every member whose own deployed token on the scene the seat is viewing reads exactly hostile (core's disposition, which every seat sees drawn). A hidden token, a secret disposition, a token on another scene, a stash and a stack read as nothing, and no flag, effect or note is consulted, so a Judge and a Player see the same warning. A temporary ally under control (`isTemporaryAlly`) is left out, since a summons takes its creature's own disposition; one whose cast record reads lost hostile and that is still a roster row (a kept stash, a deployed member) is named from the record. The open sheet redraws on a member token's disposition or hidden change (`hostileReadingMoved`, `party-actor.mjs`) and on `canvasReady`. No member is removed, blocked or re-ordered by it; the Judge decides (Order tab → Remove).
- **Member tokens** are stashed as raw `toObject()` snapshots in `members[].tokenData` when the actor joins, and re-created around the party token on removal/disband.
- **A summon is a member under an id of its own.** Summoned creatures are unlinked tokens of one world copy per creature (lib MODEL, "Summons"), so every wolf of a copy shares an actor id and could not be told apart. A summon member's `actorId` is minted for it and its `baseActorId` names the copy; `getMemberActor`, `memberStash` and `restoreMemberTokens` read `baseActorId ?? actorId`, so every other member reads as before, and `isSummonMember` is the test. `addSummonMembers(formationId, tokenDocs)` stores every member in one patch (blank cells first, stashing each token with its delta and so its flags), then deletes the tokens, then syncs the party speed, and brings the caller's copy of the record into line so a later write of it keeps them; it joins only a token carrying a cast record, never seeds a party token and fires no `memberJoined`. `addMember` routes a summon token there and refuses a creature's world copy (`summonCopy` flag) and a copy's token with no cast record; its search for the actor's own token skips any token that names a summoner, and a summon token whose summoner is not a member of that party is refused (`summonerAbsent`). `removeMembers` takes the summons of a leaving summoner with it and restores their tokens like any member's, flags included. Deployment and the stash read per member, so two wolves go out, are wounded and come back apart. A summon's token deleted while the ledger still names it ends its membership (`endSummonMembership`, on `deleteToken`): a recall clears the record before it deletes, so only another deletion reaches the hook, and a recall cannot put the creature back from its pre-deploy stash. The `party-roster` service reads the members for lib (docs/lib/API.md): rows carry `summonedBy` and `summon`, `memberOfToken` names a deployed member's party and row id, and `release` removes the records first and then the live tokens.
- **A summon joins the party its summoner marches in, and is no person.** `gatherSummons(formation, summonerIds)` (membership.mjs) runs on a GM client and joins a creature when its summoner is a real, non-summon member inside the party token, the party token stands on the creature's scene, and the creature's token carries a cast record (`summonOfData`); a creature bound by hand has none and never joins; one whose record's `lost` (`summonRecordOf`) reads `hostile` never joins, and one stamped `stays` does, and a token already held by a deployed member is no arrival. It takes nothing while a fight holds the party, and joins through `addSummonMembers`. Each token is claimed in a set the moment a gather sees it, so a second call for the same creature made before the first finishes finds it taken, and gathers for one party run one after another on a per-formation tail; the claim is released when the gather settles. Three events ask it. A summoning's placement calls lib's `acksExtras.summonsPlaced` (`SUMMONS_PLACED_HOOK`: summoner uuid, scene, token ids), which formation's `module.mjs` answers for the party holding that summoner. A summoner's joining (`acksExtras.memberJoined`) gathers the creatures it already has on the scene. A summoner out on the map keeps its creatures out: its recall (`toggleDetachMember`, `toggleMemberLeft`) and the end of a combat (`reform`, which asks every member's creatures, so a non-combatant's are caught too) call `gatherRecalled`. A summoner leaving ends in `removeMembers` and a disband in `dissolveFormation`, each restoring the creatures with their flags. A summon member is not a person: `isCasualty` and the conveyance's `heldReason` exclude it, so it is never carried, never a casualty, and never stops the column, and a recall never lists it as fallen. Reaching zero hit points ends it as a dismissal does: the stashed write (`adjustStashedHp`) that leaves one at or below zero releases it, and a deployed one's falling is read from core's `updateActor` on the token's synthetic actor (`ActorDelta#_onUpdate`), answered by `endFallenSummon` on the primary GM's client; both go through `release`, record first and then token. A person at zero hit points is not touched by either path. A summon member whose control has ended says so on the party sheet's Order tab: `summonLostOf` (formation-view.mjs) reads the record's `lost` off the placed token's actor while the member stands on the map, else off its stash, and the name line draws a link-slash for `stays` and a warning in the danger ink for `hostile`, its words in the `aria-label` and the tooltip.
- **A cast can make its creatures members with no token ever made.** `summonerParty` and `admitSummons` (membership.mjs) are the `party-roster` contract's v4 (docs/lib/API.md, which states their refusals). A person marches inside when `marchesInside` holds: a record that is no blank cell and no summon, neither deployed nor out as a stack. `admitSummons` runs behind a gather for the same party on the per-formation tail and stores each stash through `addSummonStashes` as a summon member under a minted id. No token exists to gather, so `gatherSummons` and `SUMMONS_PLACED_HOOK` are not involved. A member admitted so is stashed like any other summon member, deployed and recalled as one.
- **A member's deployment moves only by patch.** `updateFormation` keeps the ledger's `deployedTokenId`, `deployedSceneId`, `deployedStack`, `deployedCombatId`, `detached`, `detach` and `tokenData` for every member the ledger also holds, matched by actor, and brings the copy into line (`DEPLOYMENT_FIELDS`, `formation-model.mjs`). A deploy, a recall and a combat taking members over write them through `patchDeployments`; the re-anchor, a move between scenes and the roster's stash write patch them directly.
- **An unlinked member's hit points and death are their own token's.** `memberOwnToken` finds that token: the live one while the member stands on the map, else the stash. `isDown` and `isDead` take the member and read through it (`memberHp`, over lib's `tokenHitPoints` and `tokenHasStatus`), and so do `isIncapacitated` and `isCasualty`. Casualties and the speed they cost, the carried load, who deploys or can detach, who probes or searches for a trap, who rolls a party check or save, and the party sheet's down and dead markers and sight summary all count an unlinked member by the wounds on their own token. A linked member's are the world actor's. `getMemberActor` still returns the world actor (a summon's copy), and every other read of an unlinked member inside the party token (items, effects, rolls, lights, rations, experience) goes through it (ROADMAP §3).
- **A member's token placed from the roster keeps their hit points.** The system's own `TokenDocument#_preCreate` rolls a placed unlinked monster new hit points while its `autoRollMonsterHP` setting is on, which it is by default. So `deployMembers` and `restoreMemberTokens` create with lib's `KEEP_HIT_POINTS_OPTION`, and lib's `preCreateToken` hook, which Foundry runs after `_preCreate`, writes back the stash's own hit points. The same hook keeps a member's token that core moves to another scene (docs/lib/MODEL.md, "The hit-point tool"). A monster placed any other way still rolls. A token that matches its actor stashes its delta as `null`, and the roster's stash write builds the delta before writing into it.
- The **party token** belongs to a dedicated actor of the module's own `party` type (`PARTY_TYPE`, one per formation) whose `system.movement.base` mirrors the party's exploration speed (min over members' `system.movementacks.exploration`, which the acks system derives from encumbrance). `updateActor`/`create|update|deleteItem` hooks keep it in sync.
- **The party token sees.** A party actor made anywhere, the module's own creation or core's Create Actor in the sidebar, gives its prototype token sight unless the creation data says otherwise (`PartyData#_preCreate`, `party-actor.mjs`). The first environment sync to read a party token that the vision pass has never claimed (lib's `visionClaimed`) switches its sight on where it is off and stamps it (`FLAG_PARTY_SIGHT`), so a token placed before that rule is mended at the primary GM's next sync; after the stamp or the claim, sight a hand turns off stays off. Whose eyes it then borrows is `syncPartyTokenVision`, under the vision setting (§Detaching a member).
- The **party token** is the record's `sceneId` + `tokenId`. Placing a party actor's token adopts it (`createToken`, `module.mjs`); deleting it outside a disband unlinks it (`deleteToken`), unless the deletion names a **replacement**: core's move to another scene, by a `teleportToken` Region or a cut and paste, and the rules a record that follows one keeps (docs/lib/MODEL.md, "A token moved to another scene"). A replacement still flagged for the formation takes over `sceneId`, `tokenId` and `clock.lastPosition` (DECISIONS 2026-10-17).
- **Only the linked token acts for the party.** `isLinkedPartyToken(record, token)` is the one test, id and scene both. The movement and rotation hooks, the deletion that unlinks, and the combat deploy all run it, so a flagged copy of the party token (a paste, a duplicated scene) bills no turn, turns nothing, seats nobody and deploys nobody. The flag alone is evidence of a copy's origin, not of its standing. A copy is never adopted over a live link. `preCreateToken` refuses an UNFLAGGED token of a party actor while the record links a live token (the Judge is warned); a flagged creation stands, since a teleport creates the replacement before the deletion hands the linkage over. `adoptPartyToken` is the one adoption, shared by the `createToken` hook and the repair tool, and `adoptPartyActor` is the one for a party actor no record names. `truePositionToken` reads the record's own token, on its own scene, never the first token of the party actor on a scene. `addMember` refuses an actor another formation holds, for the Judge's drop and HUD button as a player's request is refused (`membership.bringInRefusal`). The repair checks `formation.partyTokens` and `formation.partyActors` find what disagrees and mend what is safe (DECISIONS 2026-11-03).
- The **party token's size** follows the party's shape (`tokenShape` on the record, set by the Order tab's On the map control, which a seat that owns a member also sets (`partyForm`); unset, the `partyTokenShape` world setting, read by `partyTokenShape`). In `order` the token is the one-cell head of its column (§The column) at every frontage and scale, and a hand resize goes back. In `fixed` the size is the Judge's: a token still at the size the module last stamped (`flags.acks-extras.partySize`) goes to one cell once, and one resized since is never written. The footprint lock (`flags.acks-extras.footprintLock`) means never resize, in both shapes. `partySizeTarget` in `scene-sync.mjs` decides, pure; `syncPartyTokenSize` writes through `TokenDocument#resize`, which holds the token's **centre** still and ignores walls and movement cost — width and height are Foundry movement fields, so a raw `update` would anchor on the top-left corner, be constrained by walls, and be measured as travel. The resize waits out the token's `movementAnimationPromise` first (an unanimated write mid-move cancels the move), reads the stored size (`_source`), carries `RESIZE_OPTION` so neither the movement hook nor the trail treats it as a walk, and re-baselines `clock.lastPosition`, since holding the centre still moves the corner the clock measures from. A width/height hook resyncs on a hand resize; a turn writes no size. Generic tokens are sized by the battlemap feature (`docs/battlemap/MODEL.md`), which exempts party tokens — one owner per token, each side skipping the other's.
- **The party token itself sheds no light.** Every carried light shines from its bearer's cell in the column (§The column, Lights), so `syncPartyTokenLight` only ever clears a light the module wrote on the token, unconditionally.

## Movement → turns

`updateToken` (x/y change on a token flagged with `acks-extras.formationId`) is processed **only in the window that automates** (`isPrimaryGM()`, [lib MODEL](../lib/MODEL.md) "Which window automates"), no matter who dragged the token. The seam is one hook and one dispatcher: [journey.mjs](../../scripts/formation/journey.mjs)'s `onPartyTokenMoved` hands a journeying formation to the journey's own engine (§The journey) and every other mode to the turn engine's. There, distance = straight-line pixels → feet via the scene grid; accumulated in `clock.carryFeet`; each full exploration-speed's worth pops one call to `advanceTurns`. `clock.lastPosition` anchors measurement (re-anchored when tracking is un-paused, on a mode change, and seeded at party-token creation). Where the move put the party is the token's **stored** corner (`storedPosition`, the document's `_source`), which the hook reads once and hands to the clock, the journey and the trap check. Every re-anchor that can meet a move still being drawn reads it too: the pause, a mode change, a recall with no body on the party's scene, a hop to a place and the step onto a shadow. A trap's halt reads after its own unanimated write, which ends the drawing first. On a client that draws the token, core animates the prepared `x`/`y` from the corner the token is leaving and runs the first frame inside the update, so the prepared value at the hook is the start of the move (DECISIONS 2026-10-17). A move queued behind another keeps the destination read when it was heard.

Before the turn engine bills a delve it reads the scene's scale: a declared delve on a map whose cell is a mile or more across (`isExpeditionScale`) bills nothing, follows the token, and whispers the scale guard once per arrival (`clock.scaleWarned`), because a turn per exploration speed's worth of feet across a mile-scale cell is not a dungeon turn. A scene that declares no system is inferred on arrival (`inferredTravelSystem`, [travel.mjs](../../scripts/formation/travel.mjs)): a mile-scale cell means a journey and a district Region means a settlement; neither means silence, and the party keeps the mode it arrived in.

## The turn's unit (RR p. 263)

The rounds a turn counts for and the turns an hour holds are the module's own
units of game time, stated in `lib/time-unit.mjs` as constants that a world's
`formation` tables of the same names stand in for:
`roundsPerTurn()`, `turnsPerHour()`, `turnSeconds()` (the hour over the turns
it holds), `roundSeconds()`, `turnsPerDay()` and `timeUnitCite()` each answer a
positive number, or the page for the cite. Every reader in this feature reads
them there (docs/lib/API.md, "timeUnit"; the ruling is in docs/lib/DECISIONS.md).
They are the clock's conversion: `advanceTurns` ticks whole turns, `advanceRounds`
counts rounds into a turn at `roundsPerTurn()`, the world clock moves a turn's
seconds a turn, an encounter's minute is a die the size of the rounds to a turn,
and the strip shows the elapsed time and the round denominator.

## Turn tick (`advanceTurns`)

Per turn, in order (mirrors JJ sequence of play step 5):

1. `game.time.advance(turnSeconds())` (setting-gated) — snapshot member effects with `duration.remaining > 0` beforehand, report the ones that hit ≤ 0 after.
2. Rest counter (or reset when `resting`); winded once the counter passes the imported `restInterval`, and never while none is imported; marker Active Effect applied/removed on members (members holding the `kw:endurance` capability skipped, `hasEndurance` in `turn-engine.mjs`). The world setting `restRequired` (default on) gates the whole step: off, the counter is held at 0 and `clock.winded` is cleared on the next turn (the marker comes off with it, silently), so no rest is counted, announced or penalised. It gates only the rest. Turns, lights, spells and the wandering throw tick as before, a Rest turn still advances one, and the settlement tick is not touched. Every surface that shows the rest reads `restEnforced()` (`constants.mjs`): the turn card's rest line, the warnings strip's winded and rest-due lines, the strip's Rest stat (`strip.delve.restOn`) and the title-bar bar (`bandBar` returns null).
3. Lit lights `remaining--`, guttering warning at 1, burnout at 0. A light lit while its kind's burn time was not imported (lib's light table) carries no count: it burns on uncounted, the turn card lists it as burning with no count, and the Kit tab leaves its count blank with the page reference as its tooltip.
4. Encounter counter; every N turns throw the resolved die against the resolved target (JJ p. 36; `turn-engine.mjs` `encounterCheck`), whispered to GMs; on encounter, pre-roll the imported distance dice (none imported, no distance) and the minute of the turn, then draw privately from the resolved RollTable. Parameters resolve zone → formation → world settings: an `encounterZone` region behavior under the party token overrides frequency/target (0 = inherit) and supplies a table UUID; else the formation's `tableId`; else announce-only.
   After the draw, the zone's `dungeonLevel` (read from the behavior's `system`) is compared with the monster level of each table that produced a result (`shiftSources`). A result's `parent` is its producing table, which is the inner one when the drawn table's results are other tables; that table's `monsterLevel` counts, else the drawn table's. Each producing table whose level resolves and differs posts one Judge-only card (`announceShift`), named for that table. A draw from the formation's own table has no zone, so no dungeon level, and never shifts; the city tick draws on its own path and never shifts either.
5. Day boundary (144 turns) → ration reminder.
6. Persist + chat summary card (public or GM-only per setting).

## The frame

The party sheet ([party-actor.mjs](../../scripts/formation/party-actor.mjs))
takes the character sheet's shape ([its model](../character-sheet/MODEL.md),
"The frame"): a band in the window header, one art row of rails around a
plate, and pill tabs under it, each tab carrying its own actions at its head.
[frame-view.mjs](../../scripts/formation/frame-view.mjs) decides every part,
cell, tab and head offline over `buildFormationView`'s result
(`tools/test-party-frame.mjs`); the sheet binds the decisions to Foundry.

**Parts.** `band`, `frame` and `tabs`, then one part per tab: `mode`, `order`,
`kit`, `sightings`, and `judge` on a GM seat only (`framePartIds`). A player's
list never names `judge`, so nothing on the Judge's tab reaches a player's DOM.
With no formation the sheet is the band and the empty-state frame; core never
removes a part that left the list, so `_onRender` removes any the render did
not configure. The `mode` part's template follows the travel mode
(`MODE_TEMPLATES`). Every part renders inside the one form, so a field on an
inactive or hidden tab still submits.

**The band** is moved into the window header after each render, as the
character sheet's is. Core renders it into the content box first, where it
takes no layout, so the tab's restored scroll is set at the panel's finished
width (DECISIONS 2026-10-17). The crest (the party image, else a group glyph) opens
the Order tab. Beside it the mode word is a select and the name an input on a
seat that owns a member (written through `partyForm`), and plain text on any
other. The
bar is a reading with no action, so a press on it drags the window
(`bandBar`): on a journey it fills with the hours walked of the day's budget
and reads the day being walked (`dayCount + 1`, the number its log row will
carry), gold once the day is spent; in the delve and the city it fills with
the turns since the last rest of the imported rest interval, red while the
party is winded, and stays empty where no interval is imported. Where the world
does not require rests the bar is not drawn.

**The rails** are one set in every mode, the same cells in the same order
pressing the same way: a mode changes what a figure reads, never which cells
the Judge's seat has. Any other seat draws a press only where it owns what the
press writes (the seat, `seatOf` in party-actor.mjs: `isGM`, `ownsMember`,
`ownsEveryMember`, `ownsParty`, `canBrowse`), and leaves a cell it cannot
press off the rail; so a player's journey rail has no search, the Judge's secret.

| Rail | Seat | Cells |
|---|---|---|
| Saves | GM; a seat owning a member, whose press rolls for the members it owns | the five party saves (`partySave`), each its glyph and short label, then the Magical toggle (`toggleMagical`) that `partySave` reads: on until turned off, kept on the open sheet |
| Figures | every seat | hit points, supplies, mouths, pace, light |
| Quick tools | GM; party checks and the delve's and the city's search for a seat owning a member, relayed as `check`; experience for a seat owning every participant | the encounter throw, party checks, a search, pause, experience |
| Sheet tools | GM; the description for the party actor's owner, the image for that owner where it may browse files; the Key on every seat | the description, the image, ownership, Tweaks; the Key |

| Figure | Delve | Journey | City | Press |
|---|---|---|---|---|
| Hit points | members below a known maximum (`hurtCount`), else a dash | the same | the same | `adjustHp` (GM) |
| Supplies | days of food; water in the tooltip | the same | the same | `consumeRations` (GM; a seat owning a member, for the members it owns) |
| Mouths | the headcount (`partyHeadcount`) | the same | the same | the Order tab |
| Pace | feet a turn, the hurried figure while hurried | feet, the readout's parts in the tooltip | blocks a turn (`rateBlocks`) | delve and city `togglePace` (GM; a seat owning a member, through the `pace` press); journey the Wilderness tab |
| Light | the fewest turns left among the lit lights | the hours to dusk or dawn | the board's hour line, else the clock | the Kit tab |

Hit points press on the Judge's seat alone and are a reading on any other. The
delve's and the city's pace presses on the Judge's seat and on a seat that owns
a member (§The player surface, "The party's own presses"); the journey's pace
is a reading with the Wilderness tab behind it. A save's and Supplies' tooltip
on a seat that is not the Judge's says the press covers the members it owns. The quick
tools press the mode's own action — the throw is `travelEncounterThrow` on a
journey and `encounterNow` elsewhere, the search `searchHour` on a journey and
the methodical search check elsewhere — and party checks open a dialog of the
checks the whole party makes (`partyChecks`). Tweaks is a dialog holding the
encounter table (`formation.tableId`), written through the form handler. The
description is the party actor's one field (`system.description`), enriched in
the reading column and edited there in the editor the description tool opens;
the form handler routes it to the actor and every other field to the
formation record. The Key (`toggleKey`) lists every rail glyph with its name,
grouped as the rails are, and says where a mode's own actions live; every cell
names itself by tooltip as well.

**The reading** beside the rails carries an overline (the mode, and on a
journey the day, the hex, the clock and the season), chips (the territory and
what the party follows, on a journey; the heads; Paused; on a GM seat the lost
compass while the party is astray), then the description. The hex the
overline, the strip and the plate name is the record's label, else the cell
the party token stands in on a hex scene (`standingLabel`), so a party placed
and not yet walked is named where it stands; the Judge's hex field holds the
record's label alone, and a player's holds the label the party believes
(`hexField`), blank while the party is shown unknown country. While the party is shown unknown country (§Lost) the
overline names no hex and neither seat gets the territory or following chip.
The plate is §The plate's: on a journey it draws the hex the party believes it
stands in, with the hex label over it; where it draws nothing it shows the
party image, which opens the image picker on a seat that owns the party actor
and may browse files. The warnings sit under
the art row, on every tab.

**The tabs** are named by the mode (`frameTabs`):

| Tab | Head | Body |
|---|---|---|
| Dungeon | for the Judge and a seat owning a member: Turn, Round, Rest a turn and Hurried; Undo the Judge's; and Trapbreaking (the one opener: every Judge's, a player's when a member they own may make the throw) | the strip (each of its four figures carries a provenance tooltip, `delveTips`); the Turn plan (§The turn plan) with its Search here for a seat owning a member (the party press `searchHere`, run on the Judge's client as the Judge's own press); the crossing (§The crossing); a member-owner's requests |
| Wilderness | for the Judge and a seat owning a member: the hex field, Next hex, Work the country, End day | the strip; Country (the cards and the encounters line for every seat; their sources, chips and brush the Judge's; §The country); Points of interest (the search's two selects at its foot the Judge's); Movement (the tiles, Back to automatic and Undo for a seat owning a member, a reading for any other) with flight's three fields; Sky (a seat owning a member: the climate card, the controls and Roll weather; any other seat while it has a reading); Day (a seat owning a member); Camp (the forecast and the suffering for every seat; exposure and declarations for a seat owning a member; throw lines the Judge's); a member-owner's requests |
| City | for the Judge and a seat owning a member: Hop (while a point of interest is in reach, and, off the Judge's seat, shown), Turn, Round, Rest a turn; Hunted here and Undo the Judge's | the strip with the city block (the blocks, the turns and the turned-around warning on every seat); The city (the pickers, the road, tracker and navigation lines for a seat owning a member; the hunter's name the Judge's); a member-owner's requests |
| Order, Train or Company | for a seat owning a member: Fastest and Undo (where the party has an arrangement), Auto-arrange, Frontage, the token shape, the column colour, Load order, Add a blank, Skill audit; Save order for a seat that may change world settings; Disband the Judge's | the ranks and the train; a blank's move and Remove for a seat owning a member |
| Kit | none | the lights and the tracked spells with the controls the seat owns (§The player surface); the add-spell row for a seat that owns a member; the maps, whose controls are the Judge's |
| Sightings | none | the journey's log; off a journey, a line saying it is kept there |
| Judge (GM seat, dashed) | the episode's state | Where they are: the true and believed plates, the compass and Shift the truth (§Lost); The episode: the lost episode's controls and note; What the party is shown: the two tiles and a player's preview (§Lost); Navigation, quietly (§The navigation throw); The Judge's hand: the six country overrides (§The country); off a journey, a line saying so |

A mode head's title carries a tooltip built from the figures the title prints
(`headsOf`: the turns and the elapsed time in a delve, the turns in a city, the
day on a journey), citing the page. On a delve or city head drawn for a seat
that owns a member and is not the Judge's, an asks line under the pills says
Turn and Round ask the Judge, and those two pills carry the ask tooltips of the
scene search's own asks (`ACKS-LOCATION.sceneSearch.screen.button`).

Hunted here is the `travel.settlement.wanted` checkbox itself, drawn as a
toggle pill; who set it stays a hint in The city. Camp is a titled section of
the Wilderness tab; a Camp tab that appears while camp time is on is the
redesign's phase 4, and waits on the camp-time state ([ROADMAP](ROADMAP.md)).

**The chevron** at the end of the tab row hides the panel under it for this
viewer. It is a user flag (`flags["acks-extras"].partyPanel`, keyed by the
party actor's id), so an observer seat can hide a panel it cannot edit, and
the window takes its height from what is left. A pill or a figure that opens a
tab shows the panel again.

**Scroll and size.** The sheet sits outside the shared scroll contract (the
`// no-scroll:` note on its classes): each tab part's root is the scroller and
is declared `scrollable: [""]`, so a tab keeps its place across the re-render
every form change causes. The window content's own `overflow-y: auto` is a
backstop. Every px figure of the frame is a canvas figure times
`--acks-extras-k`, the type-size ratio (character-sheet DECISIONS, *The canvas
figures are a specification, scaled by a ratio*); the opening width follows
it, the 640px `min-width` floor does not.

**Fresh seats.** The hit-point figure reads members' hit points, which move
without a formation write, so the sheet watches `updateActor` and
`updateToken` for a member's hit points and re-renders, debounced.

## The player surface

One sheet, two capability tiers — never two UIs. Formation state lives in a
world setting only GMs can write, so every player mutation is a **declaration**:
relayed to the active GM client, which validates ownership against the
sender Foundry's server attests (the module transport stamps it; see
[the library model](../lib/MODEL.md#the-socket-transport)) and executes.
Nothing in the payload names who asked. Players act on what is THEIRS:

| Surface | Player capability | Route |
|---|---|---|
| Marching order | Move their own character (up/down/left/right; target recomputed GM-side from the actor id, not the click's stale cell) | `reorder` |
| Roles | Take up / set down roles on their own character (10'-pole item gate enforced GM-side) | `role` |
| Lights | Douse/relight and shutter lights their character carries; add via the declaration panel; put out a light their character carries (the Kit tab's Remove) | `lightToggle` / `lightShield` / `light` / `partyPress` (`lightRemove`) |
| Character sheet lights | Light, douse and shutter a lamp on their own character's inventory tab (the equipment feature's row controls, `declareLightAction`) | `light` / `lightToggle` / `lightShield` |
| Spells | See all tracked spells; add their own via the declaration panel or the Kit tab's add-spell row; set the turns of, or stop tracking, a spell whose caster they own | `spell` / `partyPress` (`spellAdjust`, `spellRemove`) |
| Maps | See the party's maps and session status; consult (anchor) a map their character holds | `anchorMap` |
| Checks & rest | Declare listen/search/bash/track and rest turns | `check` / `rest` |
| The party's clock and day | With a member of theirs in the party: set the pace, hop to a place, enter the next hex, work the country, end the day; ask the Judge for a Turn or a Round (below) | `partyPress` / `askPress` |
| Turn plan | Lock or clear their own character's choice for the stationary turn (§The turn plan) | `plan` |
| Scouting | Step their own character out of the party token, or back in | `detach` |
| Casualties | Leave their own character behind where they fell, or go back for them | `leftBehind` |
| Traps | Work on a trap the party has found, with the modifier they type, or re-arm one they disarmed, with their own character | `trapbreak` / `trapRearm` |
| Search here | With a member of theirs in the party: open the scene search at the place the party stands in (Dungeon tab, Turn plan) | `partyPress` (`searchHere`) |
| The crossing | The party actor's owner: begin one, set it up, Throw all, End. The member's owner: Haul, the landing save, the footing (§The crossing) | `crossingRun` / `crossing` (`land`, `footing`, `haul`) |
| Train | Deploy a vehicle they own as a place beside the party token, or strike it | none: the vehicle is theirs to write (`docs/vehicles/MODEL.md`, "Deployed as a place"); only its marker token goes through the `vehicleMarker` relay |
| Conveyance | Pin their own member on foot or on a carrier they count, or hand the choice back (§Conveyance) | `conveyance` |
| Who is in the party | Bring an actor of their own in, or take one out (below) | `bringIn` / `takeOut` |
| Saves and supplies | Roll a party save, or ration, for the members they own (§The frame) | none: the actors are theirs to write |
| Experience | Deal it where they own every participant | none |
| The party actor | Edit its description as its owner; change its image where Foundry lets them browse files | none: the party actor is theirs |
| The party's form | With a member of theirs in the party: the band's mode and name; the city's pickers; flight, the Sky, the Day and Camp's declarations; the Order tab's frontage, token shape and column colour (below) | `partyForm` |
| The party's arrangement | With a member of theirs in the party: the movement tiles, Back to automatic and Undo; Auto-arrange; add, move and remove a blank; Roll weather (below) | `partyPress` |
| Forming up | From the party token's HUD, or the Order tab's Load order, with a member of their own in the party (§Saved marching orders) | `formUp` |
| Skill fields | Mark an ability on their own character a skill and set what it is used for, on its sheet and in the skill audit | none: the item is theirs |

Judge secrets never reach a player's DOM: map `quality`/`distorted` and the
mapper's proficiency exist only in the GM render context — a warped map must
be indistinguishable from an accurate one to its holders. Taking out another's
member, the clock's Undo and a Turn or Round pressed outright, Hunted here, the
encounter table, Disband and session lifecycle stay GM-only. Role,
light and membership declarations are announced publicly, so the table sees who
changed the party's posture.

**The party's own presses.** A seat that owns any member of the party presses
the mode's own clock and day from the tab's head and, for the pace, the
figures rail. Turn and Round are asked of the Judge (`askPress`) and Rest is
the `rest` declaration; the others are one closed table,
`PARTY_PRESSES` ([party-press.mjs](../../scripts/formation/party-press.mjs)):
`pace` (`{hurried}`, delve and city), `hop` (`{tokenId}`, city), `searchHere` (no arguments, delve: the scene search's own `searchHere` on the Judge's client, answering `searchClosed` where it answers `{ok: false}`), `enterHex`
(`{label}`, journey), `forageDay` and `endDay` (journey), and the Kit tab's
`lightRemove` (`{lightId}`), `spellAdjust` (`{spellId, delta}`) and
`spellRemove` (`{spellId}`), open in every mode. The party's arrangement and
sky are entries too. `movementTile` (`{mode}`, the group's word a movement tile
sets) and `weatherRoll` are the journey's; `movementFastest`, `movementUndo`,
`autoArrange`, `addBlank`, `removeBlank` (`{cell}`) and `moveBlank` (`{cell, dir}`,
`dir` one of up, down, left, right) open in every mode and announce nothing. A cell
press names its position in the record, which a stale sheet may have wrong, so it
answers `stale` for a cell that is no longer a blank, and a blank at the grid's
edge has nothing to swap with. `weatherRoll` announces and answers `quiet` where
the registry cannot roll. An entry is
`{ parse, actor?, modes, run }`. The Judge's seat runs the entry directly
(`requestPartyPress`) and announces nothing; any other seat sends `partyPress`,
and the Judge's client takes the attested sender and checks, in order: the
press is an own key of the table (`badPress`); its arguments parse, reading
only the keys the entry names (`badPress`); the sender owns the member the
entry names, else any member (`notOwner`); the party is still in a mode the
entry lists (`stale`); then `run`, the SAME executor the Judge's press runs, so
`setHurried`, `travelToPlace`, `nextHex`, `workTheCountry` and `closeDay` have
one body each. The declaration is announced after the write, with names
escaped. A relayed press never reads `judge` and never passes `override`: it is
blocked where the Judge's would be warned.

Four entries carry a mechanic of their own. `pace` names the pace it wants and
`setHurried` reports whether the record changed, so a repeat from a second seat
changes nothing and announces nothing. `hop` refuses a place token the Judge has
hidden (`noTarget`), and the list a seat is offered leaves such tokens out
(`pickPoiTarget` with `shownOnly`), so the refusal is what stops a crafted hop.
`enterHex` trims its label to 64 characters and answers `stale` when
`nextHex` writes nothing. `endDay` answers `quiet` when `closeDay` closes
nothing.

The Kit entries are the bearer's or the caster's own: each carries an `actor`
that names the member the press is the act of (a light's bearer, a spell's
caster), so the relay tests the seat's ownership of that member and not of any
member, and a light or spell the record no longer holds, or a spell with no
caster, is refused (`notOwner`, `stale`). The Kit tab draws Remove on a light whose
bearer the seat owns, and a spell's minus, plus and Remove where the seat owns
its caster; a Judge's seat owns every actor and keeps them all, and the maps'
controls stay the Judge's. The add-spell row is built for every seat from
`buildSpellTracker` (formation-view): the known spells of the members the seat
owns and those members as casters, so a seat is offered no one else's. The
add itself is the `spell` declaration, which checks the caster's ownership again.

**The party's form.** The sheet's own submit carries the record's fields, and
`party-form.mjs` writes them the same way from every seat. The Judge's seat
applies the submit directly (`applyPartyForm`, `judge: true`). A seat that owns
a member sends the part of it `pickPartyForm` keeps, as the `partyForm`
request; the Judge's client tests the sender's ownership of any member
(`notOwner`), picks the form against the allow-list again whoever sent it, and
applies it with `judge: false`. `PARTY_FORM_PATHS` and `PARTY_FORM_SLOT` are the
whole list: the name, frontage, token shape and column colour; the mode and the
hour; the city's six pickers; flight's three fields; the Sky's season, auto,
fronts, bands and footings; the day's kind, slots, declared, traps and no-sleep;
and camp's exposure and three declarations. A value is a boolean, a finite
number or a string of at most 200 characters. The Judge's fields are not in it
and so never reach `applyTravelForm` from a relay: the country overrides, the
lost note, what a seat is shown, who is in camp and its target, the default
table, the hex label, and the crossing's flag, which the party actor's owner
writes direct. `settlement.wanted` is not in it either, and `keepWanted` leaves
the stored one alone when a relayed submit does not name it.

A relayed form never carries `override`: a forced march into a party the
survival ladder bars is refused before any write (`refused: "forcedBarred"`
with the barred names), where the Judge's seat is asked (`confirmBarOverride`).
Neither path says a warning itself. The answer carries what the seat must say
(a refusal, or `warned` for a frontage that was refused or clamped) and
`sayPartyFormAnswer` says it on the seat that wrote, so a player reads the
refusal where they pressed. Whatever the Judge's client reads of the submit
comes from `PARTY_FORM_PATHS`, never from a field of the payload that names a
role, `judge` or `override`.

`PRESS_REFUSALS` gives each code its lang key and level, and `sayPressAnswer`
says it to the pressing seat: `badPress`, `notOwner` and `stale` say the
generic request refusal as a warning; `noHours` and `worked` say the forage
run's own lines as information; `noTarget`, `far` and `outside` say the
settlement hop's refusal for that code as a warning; `quiet` says nothing. An
unknown code is said as the generic refusal, and no answer at all (no Judge's
client, which the transport has already said) says nothing more.

**A drop on the party sheet.** Every seat the sheet is live for binds a drop on
it (`bindMemberDrop`). On the GM's seat an actor or a token dropped there joins
the party; on a player's it is a `bringIn`. A party carries nothing itself — its
members do — so an item is refused with the library's one warning
(`refuseGoods`, [lib MODEL](../lib/MODEL.md), "Refused aloud") and nothing is
written. The member drop refuses it, replacing the base class's on the element;
a seat the sheet is not live for has no drop to reach, and `_onDropItem` stands
behind it, where Foundry's base class would create a copy on the party actor.

**A player's own actors, in and out.** Three ways in, one way out, each a
declaration. The token HUD gives a player the party button on a token they own
where a party already stands on the scene (`partyOnScene`: one holding a member
of theirs, else the first); it is the only way in for a seat with no member,
since a party actor grants a player nothing until they have one
(`syncPartyActorOwnership`). The Order tab lists their people who stand in no
party (`bringableActors`: characters, monsters and companies, so a mount or a
wagon is left off and a drop still takes it), which is what brings in a henchman
with no token on the map. A drop takes any of their own. Each member they own
carries the leave control.

The test is ownership of the actor, never of a member: `bringInRefusal` and
`takeOutRefusal` run on the requesting client to say why, since the relay
carries no answer back, and again on the GM client against the attested sender,
which is what makes them a gate. They refuse another's actor and one already in
a party; a fight refuses nothing (DECISIONS 2026-11-25). A request
writes through `addMember` and `removeMember`, so a token is stashed and returned
as the Judge's own add and remove do, a join raises `acksExtras.memberJoined`, and
an attachment stays as it was. The token searched for is on the party's scene,
never the one the Judge happens to be viewing. A member brought in with no token
has none to return. A player never starts a party.

During a fight (`formation.combat.active`) the model keeps the fight's tokens
whole, for the Judge's add and remove and a request alike. `removeMembers`
neither recalls nor restores a member the live fight deployed: their token stays
where it fights, the actor's own once the record lets it go, and no token is made
beside the party token. `addMember` leaves a joining token standing and records
the member deployed in that fight (`deployedTokenId`, `deployedSceneId`,
`deployedCombatId`), so `reform` gathers them with the rest.

## The Judge's override

The party sheet's gear rules exist to stop a *player* claiming a torch they never
bought or a free hand they do not have. Applied to the Judge they are only in the
way: a GM who assigns the light has already decided the character has one. So a
GM action does not ask — `judge-override.mjs` puts the gear in the pack and
empties a hand to hold it, then the action proceeds.

| Action | GM | Player |
|---|---|---|
| Light a torch / lantern / candle | gear supplied, a hand emptied — unless a source of the type is drawn and unlit, which is lit where it is with nothing supplied or emptied (equipment `unlitInHand`) | refused without the gear and a spare hand; a drawn unlit source needs neither |
| Take up a role with a kit (mapper, 10' pole) | kit supplied, hands emptied | refused without the kit |

The override **never blocks**. Where it cannot finish — no such item exists in
the world to copy, or the hands are full of lit torches that sheathing cannot
empty — it warns and lets the action through anyway. A Judge overriding the rules
is not looking for a smaller refusal.

Authority comes from the **declaring** user, not the executing client:
`player-requests.mjs` passes `user.isGM`, because a player's declaration is
relayed to and executed on a GM client, where `game.user.isGM` would hand the
override to everyone.

The two mutations themselves belong to the equipment feature (`grantGear`,
`clearHands` — see [its model](../equipment/MODEL.md)); this feature owns only
the rule about *what* is needed. Missing the equipment feature degrades to
supplying nothing, never to an error.

## The party check's throw

A party check (`PARTY_CHECKS` in `party-rolls.mjs`) holds no figure and no
bonus. It names the capability that finds a member's skills (`capability`), the
Adventuring key a member without the skill falls back to (`advKey`, absent where
the rules do not permit the fallback) and which of the skill's throws it reads
(`rollKey`). `resolveCheck` then takes the abilities' resolution of that throw:

- **A held skill**: the lowest `skillThrow` (`abilities/adventuring-throw.mjs`)
  among the candidate items, each lowered by the item's Throw bonus. That throw is
  `throwOutcome` without conditions, so a ladder at the member's level, a borrowed
  throw (a `progression` target reading an imported skill's ladder), the abilities'
  `modifies` rows and the score term are already in it
  ([abilities MODEL](../abilities/MODEL.md)). A candidate with no figure, or whose
  rung is automatic or not yet open, is passed over so it cannot shadow the
  fallback.
- **No skill**: `adventuringThrow`, the better of the stored Adventuring figure
  (or the stand-in ability's) and a held skill the Judge has not switched off,
  with the bonuses that need no skill (Trapfinding's) applied.
- **Conditions** are applied here, once, as the named part `conditions`.

The result is `{target, source, bonus: 0, parts, skilled}`; `parts` lists each
ability's contribution with the page its import names, the Judge's Throw bonus
and the conditions, and the card, the Skill audit's Resolution table and its roll
read it. `bonus` stays on the result, always 0, for the trap zone and the Disarm
dialog that read it. The Skill tab's Progression and Factor fields do not exist:
a borrowed throw is the ability's own throw, edited on the ability sheet. A hand-made item matches a
check by its `checkKey` binding or, if it carries a stored target or a
level-scaled throw, by name; it contributes no bonus unless it carries a row.

`rollCheckFor` reads the natural die before the total: where `lib/throws.mjs` has
the edges imported, a member `skilled` in the check whose natural result is the
automatic-success edge succeeds, a natural result at or under the
automatic-failure edge fails, and otherwise the total against the target decides.
A Strength-scaled check (the bash) with a Strength modifier that is not zero and
no imported factor rolls nothing and answers `{roll: null, row: null, missing}`;
the party card's footnote names the member as not thrown, and the audit leaves
the member out.

## The audit roll

Each row of the Skill audit's party roster has a roll control. It rolls that ability
once for every member of the party who holds it and posts one grouped card
(`renderRollCard`, the shape a party check posts), whispered to the Judges through
`postToJudges` with no roll attached: the card states its own totals and the dice
show through Dice So Nice to the Judges.

- **Who holds it** is the roster's own identity, `abilityKey`: a member's copy answers
  to the row if its key matches, so two members carrying the same ability are one row
  and both roll.
- **Which throw**, per holder, by whether a party check takes the holder's copy
  (`boundChecks` in `party-rolls.mjs`, the reading the roster's route badges use):
  - **A party check takes it**: the holder rolls that check's throw through
    `rollCheckFor`, the function `rollPartyCheck` calls for each member. The target is
    `resolveCheck`'s, so it is the figure the Resolution table shows for that member:
    the abilities' own figure for the throw (see *The party check's throw* below)
    less the Throw bonus on the item's Skill tab and with the creature's conditions
    applied once. The die is a bare d20, plus the Strength a bash adds. When several
    checks take the copy (hasty and methodical search share one
    flag) the first in `PARTY_CHECKS` order is rolled and the card's note names it.
    A copy the check cannot be made from (switched off with no Adventuring fallback)
    makes no roll and is named in the footnote.
  - **No party check takes it**: the holder's copy rolls its default throw, the one a
    bare roll reaches (`defaultKeyOf`), through `evaluateThrow` in
    `abilities/ability-rolls.mjs`. It is `rollAbility`'s own computation — the same
    target, formula and scoring — without the dialog or the post, and returns the
    total, the target, the base the target started from and the standing bonuses
    between them (`targetModifiers`: other abilities, the throw's score, conditions).
- **The card** has a row to each member who rolled: the total (tooltip: the dice), the
  target (tooltip: for a party check, the source and each part with the member's own
  figures; for an ability's own throw, the throw, its base and each bonus) and the
  verdict. A rung that needs no throw is a row reading Success with no total; a rung
  not yet open reads its table cell with no verdict; a target that did not resolve
  says so on the row instead of failing.
- **Members who made no roll** are named in the footnote with the reason: the ability
  is not on their sheet, it offers no throw, the party check cannot be made from it,
  they are down, or the throw could not be rolled. When nobody rolls the card is still posted and says so, with the same
  footnote. A card with no rows is opt-in (`renderRollCard`'s `empty`), so every other
  card keeps returning nothing when it has nothing.
- **Nothing advances.** An audit roll spends no round and no turn and sets no
  once-per-turn mark; it is the Judge looking, not the party acting.

## The audit window

`SkillAuditApp` is one window per party. Its opener, the Order tab's Skill
audit, is drawn to a seat that owns a member; the audit's roll and its card stay
the Judge's.

- **Selects.** A Used-for select is live for an ability the seat owns and
  disabled for any other (`editable: item.isOwner`); its change is bound only
  where the seat owns the item.

- **Id.** `auditWindowId(formationId)`: core keeps one element per window id, so each
  party's audit stands beside another's, and `tools/live/formation-audit.mjs` finds the
  window by it. A second press for the same party brings the open window forward
  (`formation-actions.mjs` `openSkillAudit`) instead of building another.
- **Redraw.** The window watches the formations setting and draws again when the
  party's ordered roster changes, not for any other write to the record (the clock, a
  light), and on a create, update or delete of an ability item held by one of its
  members' world actors (a summon member is its base actor). Other actors' items and
  other item types draw nothing.
- **Scroll.** The body part's root is the one scroller (`scrollable: [""]`), so core
  restores its position across every render; `.window-content` holds it without
  scrolling. A table sits in an `.audit-scroll` box that scrolls sideways when the
  check columns are wider than the window. Control heights and column minimums are
  `em`, off the ramp's type; the opening size is the canvas figure at the seat's type
  size (`atTypeScale`).
- **Focus.** `PressFocus` returns focus to a pressed `[data-action]` control after the
  render, wired by hand as `lib/frame.mjs` wires it. A Used-for select is no action
  control, so the window remembers the item and field a change was made in and
  focuses that select after the render, until focus is held again; the change also
  drops a press still remembered, so a ruling pressed just before does not take the
  focus back.
- **Ladders.** The first draw reads the skill ladders fresh (`refreshLadders`, which
  opens every world compendium); later draws read the cache the item hooks keep, so a
  redraw stays inside the press-focus window.
- **Resolutions.** A Resolution cell reads `check.source; parts` as text with no
  page; its tooltip is the card's (`checkTip` in `party-rolls.mjs`): the target and
  the source with each part's page, built by `citedParts`, which `rollCheckFor`'s
  `sourceTip` shares. The Skill tab's resolved target takes the same tooltip. The
  Strength term of a bash is added by `rollCheckFor` alone; neither surface lists it.
  The level a scaled source names (`Searching (L3)`) comes from the lang string
  `audit.levelTag`, in the source and in the member's cell.
- **Used for.** The select's choices are `usedForOptions` (`party-rolls.mjs`): the
  unbound choice, then one per check flag, each named by its own `audit.flag.<flag>`
  string: one binding serves every check sharing the flag, so a search binding
  reads "Search", never one check's "Hasty Search". The audit's selects and the item sheet's Skill tab draw the one list. Each
  select's `aria-label` names its item; the audit's keep `data-item-uuid` and
  `data-field`, which the focus restore finds them by.
- **Sheet target.** The column is the item's stored `system.rollTarget` as `N+`, or
  an empty cell when that is not a positive number. The cell's tooltip is the page
  the item's import names (`citeOf`), else says the figure is the sheet's stored
  target. It is not the resolved figure; that is the Resolution table's.
- **Progression table.** One row per imported skill (`importedSkillFor`), labeled
  with the skill item's name, its tooltip the item's page. A rung with no value
  leaves its place blank. `skill-ladders.mjs` keeps the item beside each cached
  ladder and returns it, since `citeOf` lives above that file.
- **Corner.** The drag corner is the lib's `window-resize.mjs`, granted by the
  window's `acks-extras` class; the window declares none.

## The turn plan

What each member spends a stationary dungeon turn on (JJ ch. 2, Sequence of
Play, the Delve stage's first step). The registry and its arithmetic are lib's
([lib MODEL](../lib/MODEL.md), "The turn-activity registry"); the storage, the
column, the relay and the resolution are this feature's
([turn-plan.mjs](../../scripts/formation/turn-plan.mjs), with the order and the
party's own stops in the Foundry-free
[turn-plan-logic.mjs](../../scripts/formation/turn-plan-logic.mjs)).

- **Storage** is the party actor's `flags["acks-extras"].turnPlan`, lib's plan
  shape keyed by member actor id. A member with no entry keeps watch. Only a GM
  client writes it, and it is written whole: the flag is a forced replacement,
  and an empty plan removes it, since a merging update would keep an entry the
  new plan dropped. The party sheet redraws on the actor's own update.
- **The activities** register at init on every client
  (`registerFormationActivities`), because a player's column and refusal are
  computed on their own client from the same declarations. The two searches,
  listening and dungeonbashing are group checks under their `PARTY_CHECKS` keys:
  each resolve queues its member (`queueGroup`) and the turn rolls each queue
  once. The two Trapbreaking columns offer one option per trap the party has
  found within reach (`knownPlacementsNear`) and refuse as the disarm dialog
  does (`disarmRefusal`, as `trap:<reason>`); each resolves through
  `attemptDisarm`, asking the user who locked the entry. Battering a door registers with no length: the time is the
  picked door row's, imported, but a plan entry names no door (ROADMAP, "The
  turn plan"), so it is offered disabled, with no reason beside it, and cannot
  lock. Rest is registered under
  lib's `REST_KEY`. Every other length is one turn: a pace is structural, and no
  activity the formation registers is round-length (`length`, under
  Resolution).
- **What stops a member** before any activity is asked (`memberBlock`, in this
  order): not in the party, the party moved this turn (`clock.movedThisTurn`),
  the party is held in a fight, the member was left behind, is out on a
  detach, or is down. Then lib's `lockActivity` order: unknown activity or
  option, the activity's own block (a hurried party's hasty search, a member
  with no throw for a check, a trap's refusal), already used this turn, not
  imported. Listening's once-a-turn is the party check's own mark, which only a
  moving party sets, so a plan never limits it further.
- **The column** is the Turn plan section on the Dungeon tab: a row per member
  with what they locked (or Keeps watch), the reason that stops every choice
  when there is one, and, on a seat that may choose for them, a staging select
  of what `offeredActivities` lists (a refused choice is listed disabled with its
  reason, and a not-imported one always; the Judge's list holds every other
  refused choice enabled, and offers choices for a member the party's own stop
  holds) with Lock and Keep watch. The Judge chooses for anyone and is warned,
  not stopped: `lockPlanAsJudge` writes a choice a player would be refused
  (`lockForJudge`) and the row carries a note, "a player would be refused:
  <reason>", held on the sheet (`planNotes`) for the turn it was made on; no
  member, no such activity or option, a choice with no imported length, a
  refusal with no words and a Trapbreaking refusal the throw would meet again
  (`judgeTrapRefusal`, which is `disarmGate`'s block for a Judge: a trap spent,
  not found or absent, a character with no throw) stay refused, with the gate's
  reason. A player chooses for a member they own,
  refused on their own client with the reason in a toast and in a note on the row,
  then relayed as the `plan` request, which the GM client decides again with
  `lockPlan`, which refuses, against the attested sender and announces. When someone chose Rest, a line
  says whether the turn rests or who still owes it. A registrant words its own
  choices and refusals: an option's string `label` follows the activity's name
  in the select, as a lang key when one exists and as text otherwise; and an
  activity declaration's `reasons: {prefix, root}` makes every refusal it
  answers as `<prefix><code>` read from the lang key `<root>.<code>` (the
  root's `.other` for a code with no line, nothing for `<prefix>notImported`,
  lib's generic line when the root has neither).
- **Resolution** runs on the Dungeon tab's Turn and Rest a turn presses and a
  player's rest request (`resolvePlanTurn`), never on a turn that movement or
  combat rounds complete (the Round press, below, is the one other). The order is `runPlanTurn`'s: whether the turn rests
  is read first (the Judge's Rest, or every member taking part who owes rest
  chose Rest; a member with Endurance owes none); the clock spends one turn;
  lib's `advanceTurn` counts the plan down at the clock's new turn and the
  stamped plan is written; the due entries resolve; each group check is rolled
  once with `rollPartyCheck(formation, key, {only, spend: false})`, one card to
  the Judges with a row for each member who chose it. Every roll the plan makes
  passes `spend: false` (`rollPartyCheck`, `attemptDisarm`; `batterDoor` and
  `travelToPlace` take it too), so a planned turn spends the clock exactly once.
  An entry whose activity, option or member is gone is dropped, and a dropped or
  failed entry is a line on a Judges' note card.
  A registrant's activity declares `length: "round"` (a field lib keeps
  untouched; no `length` is a turn) to resolve on the Dungeon tab's Round press
  instead (`resolvePlanRound`, called by the `advanceRound` action after its
  round advance, and by no round that movement, combat or the crossing
  counts). It spends no clock time: each unstamped round-length entry of a
  member who takes part is stamped at the clock's current turn, the plan is
  written, and the entries resolve (`runPlanRound`), so the next Turn or Rest
  drops them and a second press resolves nothing. Turn-length entries are not
  counted down. A Turn or Rest press resolves the round entries still due
  first, and answers the round's outcome as `round`.
- **A move** cancels every open entry, a multi-turn entry's progress with it,
  and says whose on one public line (`cancelPlanForMove`, from the movement
  hook where `movedThisTurn` is set).
- **A fight** (the party token's combat deploy) cancels the open single-turn
  entries and keeps a multi-turn entry with its progress, and posts one public
  card naming each (`cancelPlanForCombat`); an empty plan posts nothing.

## Roles that need a kit

`ROLE_GEAR` states what a role's holder must be carrying, in the shape the grant
API reads — so ONE list both refuses the role and, under override, supplies it.

- **10' pole** — a pole or polearm. Carried, not held: probed with and set down.
- **Mapper** — a quill and parchment. RR p. 266 gives the requirement as "both
  hands occupied", and this is what occupies them: **one hand per piece of kit**
  (`ROLE_HAND_COST`), for as long as the role is held. That is what makes mapping
  and a drawn sword mutually exclusive.

Taking up a role whose kit is held asks the equipment feature for the spare
hands first — through `spareHands`, as `prepareToLight` does for a light — and
refuses with the held-hands clause when they are short; the Judge's override
has already emptied them. Setting a role down is never gated.

`handsOccupied(actorId)` is the equipment feature's count of the hands a role's
kit has filled (its lights it reads through lib's `bearerLights`), and
`kitInHand(actorId)` the kit items the holder carries in hand order — the
quill, then the parchment — which the equipment feature lists at the hands.
Taking up or setting down a role fires `acksExtras.roleChanged` so the loadout
recomputes, exactly as `acksExtras.lightChanged` does for a struck light.

### The mapper is vulnerable

A member holding the Mapper role carries the system's Vulnerable condition
(RR ch. 6, "Marching and Mapping"). The module applies it itself and a Judge
does nothing. It shows on the member's sheet (Effects tab) and as a status on
their token.

- **Outside a fight:** held for as long as the role is.
- **In a fight:** held through every round the mapper is surprised (the
  system's own `surprised` status, which the system lifts). It lifts on the
  mapper's own initiative turn in the first round they are not surprised: that
  action is spent stashing the kit. `updateCombat` on the active GM's window
  reads the active combatant; when it is the mapper's body and the mapper is
  not surprised at that moment, it writes the stash mark on the Combat,
  `flags["acks-extras"].kitStashed[<member actor id>]`, then syncs. From the
  mark to the combat's end the hands are free. Drawing a weapon afterwards is
  the ordinary readying rule, not this feature. From round 2 on, the delete of
  a surprised effect on the active combatant is a second cue, since the system
  does not await its own lift.
- **A mapper with no combatant** in the tracker never gets a turn, so the
  condition holds for that combat.
- **After the combat** (`deleteCombat`) the mark goes with the Combat and the
  role's condition returns.
- **Never held:** a dead member (the `dead` status, or the record's `dead`), one
  the party left behind, and a stack. An unlinked member carries it on its
  deployed token's actor only.

`scripts/formation/mapper-kit-logic.mjs` holds the verdicts (`kitHeld`,
`stashesNow`) with no Foundry globals; `mapper-kit.mjs` reads the formation,
the tracker and the actors (`syncMapperKits`, `stashOnTurn`); the reconcile is
the `mapper kit` step of `runEnvironmentSync` in `scene-sync.mjs`, above the
fog switch, so it runs with fog management off, on the active GM alone. A
death, a hit-point change on a mapper-role member and a combat's end re-run
the sync (`module.mjs`).

The effect is `lib/held-condition.mjs`'s: one effect under a fixed `_id`,
marked `flags["acks-extras"].heldCondition = "mapperKit"`, registered as a
managed effect so a hand-delete is refused. Hold and release touch only what
carries the marker: a Vulnerable a hand set is never removed, duplicates
collapse to one, and a marked effect a hand disabled stays disabled. Whoever
no longer qualifies (role set down, member removed, an actor no formation
holds) has the marked effect deleted by the same sweep.

## Mapping

Whether a party is mapping is one verdict, read by the fog, the scene's
measurement flag, the Map item, the warnings strip and the Kit tab's Maps
section (RR ch. 6, "Marching and Mapping"). It is two checks that never merge:

- **Light decides whether anyone maps.** A mapper the light does not reach
  draws nothing: the party is not mapping, the scene's measurements read "?"
  and the fog closes as it does for any party that is not mapping.
- **Proficiency decides how good the record is.** A party that maps with no
  proficient mapper keeps its fog and gets vague measurements (`measure-fuzz.mjs`'s
  `fuzzy`), and its Map item is warped when archived. The Judge alone is told
  of it: the proficiency warning is built for a GM seat only.

Several mappers are allowed, each with their own facts. `mappersOf`
(`mapping.mjs`) gives, per Mapper-role member in marching order, `{working, lit,
litBy, proficient}`; `mapper-logic.mjs` turns them into the verdict with no
Foundry globals (`formationMapping`, `mapperLit`, `measureModeFor`).

- **Working.** The actor exists, the party has not left the member behind, the
  cell is not a stack, the member is not down or dead, and the member's own
  token does not stand on another scene (`memberCanWork`). A mapper who is not
  working maps nothing and is no one's proficiency.
- **Lit.** With the light requirement on (`mapperNeedsLight`, the Judge's
  automation switch), a mapper is lit by the day outside (a delve's scene
  darkness below one half, a journey's clock by day: `ambientBright`), or by a
  light whose bright reach covers the mapper's place, or by a lit, open flame
  whose reach is not imported, or by a member's shining magic light that states
  no band at all, the blank bands a cast writes (`litBy` says which;
  nothing is a figure; the tooltip reads "a light is lit"). With
  the switch off the module assumes light and reads none. A light shuttered by
  hand, stowed, doused or closed lights no one.
- **The mapper's place** is the centre of their cell in the party's column, or
  of their own token while they stand out on the map. The light reaching it is
  `lib/light.mjs`'s `brightestLightAt`: the scene's ambient lights and tokens'
  lights (a darkness source and a light outside its activation range left out),
  plus the formation's own record, which the sweep reads whether or not light
  sync draws the column's lights on the canvas: each bearer's flames and effect
  light from their cell, and a deployed member's from their token. Straight
  line, through no wall.
- **Proficient** is the actor's `kw:mapping` capability or a Mapping ability
  (`actorMapsProficiently`). The verdict counts it only over the mappers who are
  mapping (working and lit), so a proficient mapper in the dark does not make
  the record; `getMapperActor` (who holds a new Map item) and
  `mapperIsProficient` (whether an archive is warped) count over the mappers
  who can work, lit or not.

Not mapping, in this order: no mapper, a fight on, a hurried pace, no mapper who
can work, no light reaching any who can. A scene's measurement is exact in a
fight and with a proficient party mapping, vague with an unproficient one
mapping, and "?" when no party on it is mapping.

`scene-sync.mjs` runs it: the measurement and its release stand above the fog
switch (so they follow with fog management off), the fog and the auto-started
map session below it. Fog closing or reopening is announced to the GMs by
whisper. Nothing that moves a light writes the formation record, so
`module.mjs` listens for what does (the day turning, an ambient light, a token's
step or light, a magic light's shutter or its item's container, the Judge's light
and measurement switches) and re-runs the
sweep, debounced, on the active GM.

The Kit tab's Maps section shows the state ("Mapping" or "Not mapping") with a
tooltip naming, per mapper, whether they can work and what lights them, and the
pause a fight or a hurry puts on it. Neither the strip nor the tooltip says
whether a mapper has the proficiency.

## Which way the block points

A deploy lays the marching order out as a block: files spread across the line of
march at the current `frontage`, ranks stack up behind the front one. Which way
that block *faces* is the party token's own `rotation`, snapped to the nearest
cardinal (`snapHeading` / `formationHeading` in `formation-model.mjs`). Nothing
stores a heading — Foundry writes `rotation` itself whenever a token is dragged
or walked (core's `tokenAutoRotate`, on by default), so the party token is
already a record of which way the party last marched, and turning it by hand is
how a Judge aims the block.

`HEADINGS` carries each cardinal as a `forward`/`right` pair of unit vectors in
scene space (y grows downward, so south is `+y`). `formationOffset` lays file
along `right` and rank against `forward`, which keeps every offset an exact whole
number of squares — no angles, no rounding. Foundry's rotation is zero at
**south** and runs through west at 90.

`blockOrigin` fits the whole block onto the scene before anyone is placed, and
does it over the block's real reach in each direction rather than assuming span
is horizontal and depth vertical: those two exchange axes the moment the party
turns east or west, and a block that reaches up and to the left has to be held
off the *top* and *left* edges. Origin and cells are computed against one heading
read, passed down from the caller — re-reading it per cell would let a token that
turned mid-deploy place a body outside the room the clamp had made for it.

A party whose trail holds a step lays out along that trail instead
(§The column); the block is the column of a party that has walked nowhere.

## The column

The party token is the head of a marching column: rank 0, file 0, one cell
(§Data flow, the party token's size). Rank *r* stands on the cell the head stood
on *r* cells ago (§Spacing below for a world with the frontage figures); files spread along the right hand of the way the column walks
at that rank. Past the end of the trail the column runs on straight, away from
the trail's oldest step, or behind the heading when the trail holds no step, so
a column that has walked nowhere in the open is exactly `formationOffset`'s
block. A stack takes one body per head, and the member after it starts after its
last (`memberCells`). All of it is `column.mjs`, pure: `columnCells` lays the
bodies, `columnFor(record, token)` reads them off a party token.

**Walls.** No body stands across a wall from the body it steps out of. A file
spreads along the right hand while each step from the file before it is open,
then along the left hand the same way, and a body neither hand reaches stands
in the next rank, so a column in a passage narrower than its frontage runs
deeper. Past the trail's end the column turns a quarter, right hand first,
where its way back is shut or already the column's; boxed in, the ranks left
stand on the last cell it reached. A cell off the scene is shut like a wall.
The test is `wallTest` over the scene's walls on the party token's level:
a centre-to-centre step crosses a wall that restricts movement, decided as
core's movement collision decides it (an open door passes, a one-way wall stops
only a step from its shut side, a wall naming no level stands on every one).
It reads the walls themselves, not the canvas, so the Night Vision sweep and a
deploy on a scene nobody is viewing see the same column.

**Spacing.** The book spaces a column by frontage and interval (RR ch. 6,
"Combatant Frontage and Interval"), not by cell. Three figures arrive through
the importer into the `formation` document: `marchFrontageFeet`,
`wideFrontageFeet` and `rankIntervalFeet`. The column is spaced when all three
are above nothing and the scene says what a cell is worth
(`columnSpacing(scene)`, pixels from feet at the scene's scale); otherwise every
body stands one to a cell, with no notice and no setting. Spaced, `columnPoints` lays the bodies:

- Rank *r* stands *r* × interval along the line through the spine cells'
  centres from the head (the spine is the same cells the one-per-cell layout
  walks, so a bend bends the line); the line runs on straight past the trail
  as the spine does.
- A rank's first body stands on that point. Files go to the right hand, then
  the left, each centred a half-frontage past the body before it, so widths sum
  rather than snap to a grid. A file is open when its far edge stays on the
  scene and no wall that stops movement lies between the body before it and
  that edge (`stepCrosses`); a body neither hand reaches goes to the next
  rank, as in the one-per-cell layout.
- A body is wide (`wideFrontageFeet`) when it is an individual whose equipped
  melee weapon is large (`system.size`) and deals bludgeoning or slashing
  damage and none that pierces, read across the weapon's base and alternate
  damage (`isWideBearer`, core fields only; the piercing exclusion is an
  inferred reading, DECISIONS 2026-11-13). Everyone else, a stack's bodies and a
  blank included, takes the march frontage.
- At most the frontage stand to a rank, as before.

`columnFor` returns `cells` (always the one-per-cell layout), `points` (the
centres the bodies stand on, which are the cells' centres while unspaced) and
`sizes` (the width of each body's drawn square). Every reader of where a body
stands reads `points`: the drawing, the column's lights, the mapper's place and
the carried light points.

**Where a column is laid.** A square grid at a scale where a cell is a body's
ground (`sceneHasColumn`): a hex map, a gridless one and a mile-scale map lay
none, and every body there stands at the head. Spacing applies only on a scene
that lays a column.

**The trail** is `flags.acks-extras.trail` on the linked party token,
`{sceneId, points}`, cell corners newest first, at most one longer than the
party has bodies (`trailBound`: a column squeezed to single file is that deep,
and the cell before the oldest tells the last rank which way it walked; a spaced
column whose rank interval is wider than a cell keeps the cells that reach its
last rank, and an interval of a cell or less keeps one per body). The primary GM writes it from the
party token's own update (`column-trail.mjs`), after the step's animation, as a
flag-only write that neither moves the token nor bills the clock. The path is
the move's own waypoints (`options._movement[id].passed`); a scripted move with
no path walks from where the trail last left the head, one step at a time. Each
early return of the movement hook has its own answer (`trailDecision`):

| The update | The trail |
|---|---|
| A walk, a trap's halt included | extended along the walked cells |
| A priced walk to a point of interest, a step onto a lost party's true position, a teleporting waypoint | reset to the head |
| A turn on the spot | reset to the head: the Judge is aiming the column |
| The module's own resize | kept |

Stepping onto a cell already on the trail cuts it there: the head turned back
over its own column. A trail written on another scene, or one that does not
start under the head, is ignored (`usableTrail`). With no GM online nothing is
written, and the column reads straight behind the head.

**Drawn on every client** (`column-view.mjs`), in the `order` shape only. The
column is laid again each time the party token refreshes, from the stored
trail, the move this client was told about (`moveToken`) and the token's live
position (`liveTrail`), so the bodies follow the head around a corner while it
walks. Every body gets a translucent square in the party's tint, centred on its
point and as wide as its frontage (a cell while unspaced), the head's under the
token, and every body but the head its member's portrait; the
head's portrait is the token itself. The tint is the record's `columnColor`
(the Order tab's Column tint), else the token's disposition colour. The drawing sits in `canvas.controls`, which fog does not mask, so a
player's seat shows each body only where `canvas.visibility.testVisibility`
passes for its cell, and nothing while the party token is hidden from that seat;
a GM sees the whole column. In `fixed` nothing is drawn.

**Lights.** Every bearer still inside the party token who holds a lit,
unshuttered source, or whose effects shed a magic light, sheds it from the
point their first body stands on, in both shapes (`columnLights`: each radius the
larger of lib's `emittedLight` over the bearer's flames and the `extraOf`
callback, which `column-light.mjs` answers with lib's `effectLight` of the
member's actor, so a member with only a magic light gives a point). A point
carries the `kind` that won, and a `magic` one is drawn with lib's steady look
instead of the flame's. A deployed bearer is excluded; their own token carries
the light, flame or magic (lib MODEL, Senses). Each point is a
client `PointLightSource` (`column-light.mjs`), created, moved and destroyed with
the column, never a document: lighting, dousing or shuttering is a record write,
and every client rebuilds. Its radius is the figure in feet converted to the
scene's units, with no token padding (lib MODEL, Senses). The `syncTokenLight`
world setting turns all of it off, and a hidden party token sheds nothing.
An effect or an item with effects that changes on a member lays every column
again on every client (`column-view.mjs`), a drawing only. A column point
counts only a shining light (lib MODEL, Senses). The Kit tab's Light Sources
section lists each member's magic lights after the carried rows
(`magicLightRows`): the item the effect rides on (else the effect's name), the
bearer, and the reach in feet, with no burn time; the figure's tooltip names the
effect and its item or bearer, and an effect with no reach says it is not set and
shows no number. A light a cast wrote carries the spell's page (`cite`, magic
MODEL): its tooltip names the spell, the bearer and that page beside the reach,
and with no reach typed its cell is blank and the page alone is its tooltip. A
blank figure keeps a cell to hover. Each row carries a state badge, Shining, Shuttered or Stowed,
whose tooltip says why (worn, stowed in a named container, shuttered by hand),
and a Shutter or Open button shown only to a seat that owns the effect
(`shutterMagicLight`, beside `toggleShield`). The button writes the effect's own
flag with no relay, and every control names the item, never the effect. A row
whose reach is blank also shows a Set reach button to a seat that owns the
record (`effect.isOwner`, `setLightReach`): it opens core's own effect sheet on
the record, where the bands are typed, and the action asks `isOwner` again when
pressed. The blank cell's tooltip stays the page alone. A
member's sheet redraws on an item's change as well as an effect's, so a seat
that is not the primary GM sees a light stow or return.

The section opens with one reading line, Light here, for every seat that sees
the tab (`lightHere`): the stage at the party's own token, named as lib's four
light levels are (daylight, bright light, dim light, dark), read by
`lightLevelOf` at the formation's linked token (`getPartyToken`) on the scene
`isPartyInDark` reads. Its tooltip is a provenance: the deciding source's kind in
words, its name where it has one, and the page the reading cites (the sky's
chapter, a placed light's daylight band); a source with no page carries none, and
a dark point, which no source decides, has no tooltip. A token source is named
only to a seat holding at least Observer on the token's actor
(`canNameLightSource`); any other seat is told the kind and the page. A party with
no token on its scene, or with a hidden one (a hidden token is not a light's
reading point), has no line, and so has a party that is journeying, whose night
is `journeyIsNight` and not the sky this reads; nothing says a reading is
missing. The open sheet redraws on the party scene's darkness or environment, on
a placed light created, changed or deleted there, on the party token moving,
hiding or resizing, on any token there changing its light, and on a token that
emits light (`tokenEmitsLight`) being created, deleted, moved, hidden or raised.

Below the lights, the Kit tab offers a cast of a light spell (`light-cast.mjs`
over `magic/light-offers.mjs`). Its menu lists, for each member the seat owns
(every member for a GM), each spell carrying a light row that is not reversed,
once per list the member can cast it from now, or off list where the spell is on
none of the member's lists. The line under the menu is `standingLineOf` over the
character sheet's `magicStanding`, so its list, level and slot words and their
tooltips are the Magic tab's; a levels-mode caster with no list tooltip takes the
spell's page, and its slot count names the sheet's own field. A refusal the
Magic tab's `listGate` gives is written under the line: a Player's Cast is
disabled by it and a GM's is not. Cast checks the item's own ownership again and
calls the spell's `use` with the list picked, so the caster's cast window is the
one every other door opens. The menu's pick is held on the sheet
(`lightCastPick`) across redraws; a member's spell list, class flag or spell
items changing redraws the row.

Whether the party carries light at all (`formationHasLight`) reads both kinds:
a lit, unshuttered flame on the record, or a member with a shining magic light
(`magicLights` in the shining state, with or without a reach: a cast writes its
bands blank until a reach is imported or typed). It decides `isPartyInDark`, and so the
dark pace, the roster's blinded marks, the strip's darkness and no-light
warnings and the encounter card's signature. The dungeon turn card prints its
no-light line only where no flame is lit and `formationHasLight` is false, and
the party sheet's header light cell, with no flame lit, names the state of a
shining Kit magic light instead of the no-light figure. A flame counts whether or not its
reach is imported, and so does a magic light whose reach is blank, so an Add
effect left blank lifts the darkness; only the figure readers (the token and
column light, lib's `lightLevelAt`) read nothing from it. A magic light that
states no band at all lights a mapper as an unimported reach, as a flame
does. A dim-only magic light lifts the dark for the pace but lights no mapper,
whose verdict reads bright reach only; a light with any band typed is a figure
somebody set, never an unimported one; a
daylight radius is bright reach (lib MODEL, Senses), so it lights a mapper
within it. The Kit row leads with a stated daylight band ("{n} ft daylight"),
then the bright and dim pair.
`carriedLightPoints(scene)`, published on the formation namespace, is the same
set at rest, read from the stored record, position and trail, for the Night
Vision sweep (lib's `brightestLightReaching`), which runs on scenes no canvas is
drawing.

**Deploy and restore read the column.** Unspaced, a combat deploy and a grid
restore lay everyone on the column's cells (`columnPlacement`) once the trail
holds a step, or where a wall cuts the column laid without one; otherwise they
lay the straight block, which shifts whole onto the scene where the column
turns at its edge. Spaced, they always lay the column, and each body's token
stands on its point where it fits: the token's own width and height (a stack's
bodies are one cell), centred on the point and shrunk a pixel, touches no wall
that stops movement (an open door does not stop it, a one-way wall stops by its
line whichever way it faces) and lies on the scene (`deploySpot`, `spotFits`).
A token that does not fit stands on its body's one-per-cell cell, which is
`cells` beside `points`; the rest of the column keeps its points. Another body
standing there is not a misfit: bodies may overlap. Positions are whole pixels.
Recalling a spaced deploy re-forms the party token on the cell corner nearest
the first recalled token.

## Saved marching orders

`marching-templates.mjs` remembers an arrangement — who stands where, what each
of them is doing, and the frontage — under a name, in the world setting
`acks-extras.marchingTemplates`. It records the SHAPE and nothing else: no token
snapshots, no hit points, no lights, no clock, so restoring one can lose an
arrangement and never a character.

The word *template* already means the Monster Manual's stat-by-rank pages in
this family (`lib/template-logic.mjs`), so this surface says **marching order**
throughout.

The file's `publicApi` is published as `acksExtras.formation.marchingOrders`,
under the names save, apply, get, list, delete, formUp and reconcile. The guide's
"Calling it from a macro" section gives their use.

`reconcile` is pure and returns new member records rather than editing the ones
it was given, because the party an order is applied to is never quite the party
it was saved from:

- a saved cell naming someone no longer in the party is **dropped and the line
  closes up**, counted in `missing` so the absence is reported rather than
  implied;
- a member the order never knew about is **appended** with their current roles —
  an arrangement is not a roster, and may not discharge the henchman hired since;
- a role whose gear the character no longer holds is **refused**, on the same
  rule `toggleRole` applies, and counted in `skipped`.

Blank cells come from the saved order alone: the arrangement owns the shape.

**Forming up** (`formUp`) applies the order and gathers anyone standing on the
map back inside the party token. It is refused during a combat on the same
ground `toggleDetachMember` is — the fight owns who is on the field — and it
re-anchors `clock.lastPosition` *before* the party token moves to the reform
point, or the jump would read as the party having walked there and spend dungeon
turns nobody took. Role changes are announced one at a time exactly as
`toggleRole` announces them, since a role can fill hands and the equipment
feature recomputes a loadout off that hook.

The party sheet's Order tab saves and loads orders. Save order is drawn to a seat
that may change world settings (`seat.canSaveOrders`) and writes the setting
directly, since the list belongs to no party; Load order is for any seat that
owns a member and sends the chosen order as `formUp`. The party token's HUD carries a **form
up** button, which appears only once at least one order is saved and skips the
picker when there is only one to pick. Both hand the picker's answer to
`carryOutPick`, which forgets the order or forms the party up into it. The
button is drawn to the Judge and to a seat that owns the party token's actor and
a member of the party; that seat's pick goes to the Judge's client as the
`formUp` request, which checks the sender again and answers `{ ok: false,
refused: "inCombat" }` while a fight holds the party. The picker offers
forgetting an order only to a seat Foundry lets write world settings.

## Traps

A trap is **a document, a placement, and a sequence**, and the three are
deliberately separate.

The **document** is an `acks-extras.trap` Item: what springs it, how it is built,
who it catches, and — as six rows on `levels` — how it resolves and what it deals
at each of the six levels the books print it at. `level` is not a fact about the
trap but the row in force, and `tier` is how everything reads it; a scything
blade is one trap whether it is laid at 1st or 4th. It is shared — one blade, laid
in four corridors — and the importer materializes the Judge's own book into
it, one document per printed trap with all six rows filled. Nothing here holds a
printed trap.

The **placement** is either a `acks-extras.trapZone` region behavior or a trap
layer flagged onto a wall. Both carry a reference to a trap, the state of that
burial (`armed` → `found` / `disarmed` / `discharged`), two per-character ledgers
— who has spent their hasty Trapbreaking attempt on it and who has spent their
automatic hasty search, each against the level they spent it at — and `known`.
`trap-zone.mjs` reaches both through one `Placement` shape, so the rules are
written once.

`known` is **what the party has learned**, and it is not derivable from the
state: a trap found, disarmed and then re-armed by the party's own thief reads
`armed` again and is still perfectly well known, while one the Judge rebuilt
reads `armed` and is a fresh secret. It is the stage the markers and the
Trapbreaking target list are gated on — a Judge sees every trap, everyone else
sees only what the party has found.

**Disarm or discharge.** A made Trapbreaking throw writes the trap `disarmed`
(and known) first, then asks whether to discharge it instead, without waiting
for the answer: the card, the clock spend and the return (`outcome:
"disarmed"`, with `asked`, the promise that settles once the question is
answered and its consequence written) come at once. Only an answer of `true`
discharges, and the late write goes over the trap read again at that moment
and only if it is still `disarmed`, so a Judge's reset or re-arm in the
meantime stands; a discharge is followed by one whispered line
(`dischargedAfter`). The question is the thrower's, so
`attemptDisarm` takes `askUserId` and puts the dialog on that user's own client
through `executeAsUser` (`lib/sockets.mjs`, the `trapAskDischarge` handler,
registered on every client by `registerTrapZoneSocket`): the relayed player
request names the requesting player, the Trapbreaking window the Judge's own
user, and the turn plan the user who locked the entry (`entry.by`, the id of
the user who declared it, which `resolveDue` hands a resolver as its fourth
argument). With no `askUserId` the dialog opens on the running client, and the
handler refuses a call a player's client sent. An answer that never comes (the
user offline, no socketlib, a throw, the dialog dismissed) leaves the disarmed
trap written first, so a lost question never loses the trap's state. The throw reads its natural die before the total
(`lib/throws.mjs`), as the other party checks do.

A trap wall **restricts nothing**. The party walks through it as though it were
not there; what stops them is detection, applied by moving the party token back
to the crossing point. That is also what makes a trap layer safe to put on a
door, which is where the book's most famous trap lives. A trap AREA is created
`visibility: GAMEMASTER` for the same reason: players are given the Regions
control, and Foundry's default renders a region to anyone who opens it.

Because a flag write is a merge, a trap patch is merged in code and written as a
`ForcedReplacement`. A merge cannot empty anything, and emptying a ledger —
`{repeatLock: {}}` — is precisely what rebuilding a trap has to do.

**Laying one is a wall preset, not a placement.** With walls selected the tool
lays a trap layer on each; with nothing selected it stores the tripwire as the
data new walls are created with and hands over the drawing tool, so the Judge
drags the line where it goes. The pip on its button — core's own, lit off
`createData` — is what says the next wall drawn will be trapped. Both trap tools
sit on the **Walls** control and traps have no control of their own: leaving a
placeables layer releases its selection, and a selected wall is what both tools
act on.

**The marker is also the control.** For a Judge in trap-editing mode — the Walls
or Regions control — the marker takes core's door gestures: **left** sets the
mechanism or makes it safe, **right** decides whether the party can see it, and
hovering names the trap, its state and who is looking at it. A ring round the
glyph is the Judge's reminder that the party can see that one. Both gestures are
the Judge's hand moving directly; a throw is Trapbreaking and has its own dialog.
Everywhere else — every other control, and every non-GM seat — the markers are
drawn and inert, so nothing answers a mis-aimed token drag.

The **sequence** is the sequence of play's, not §7's own order:

1. **Searchers throw first**, and not only against the trap in the way. A thief
   at exploration speed automatically hasty-searches everything he passes
   within the imported reach (`searchReachFeet`, and `poleSearchReachFeet` for
   a pole-bearer, RR ch. 6 Searching) — measured against the ground the party
   WALKED, not where it stopped, so a pit beside the corridor gets its throw.
   The reach is the character's and the distance is the party token's, so a
   searcher's own rank, at the rank depth below, is subtracted from it:
   `searcherReachFeet`, and `autoSearchers` keeps those whose reach is left
   over. Each searcher gets ONE throw per trap per level, because the
   automatic throw is a hasty search and carries the hasty search's price;
   without that ledger a party finds every trap in the dungeon by shuffling
   back and forth over it. The sweep is silent — it posts nothing unless
   something is spotted.
2. **The pole probes** `poleLeadFeet` ahead of its bearer (RR ch. 6 Traps and
   Trapbreaking), converted to ranks by the rank depth (`poleLeadRanks`, which
   can be a part of a rank), with its own secret die.
3. **The party walks in**, rank by rank, each with its own secret die.

**Traps stack.** One move can meet any number of armed traps. `livePlacements`
lists them in the order the party meets them: every armed trap wall the path
crosses, nearest first, then every armed trap-zone behavior under the token
(`behaviorsUnder`, one per behavior, so one region carrying two trap behaviors
counts twice), in the scene's region order. The sweep runs once, against every
trap in reach and every trap in the list. Then each trap resolves in turn with
its own card, its own search rows and its own pole-and-ranks probe from the
front. A wall that halts the party (found by the sweep, or sprung) ends the
walk there, since the party is pulled back short of its line and reaches
nothing beyond it. A zone halts nothing, so every zone under the party
resolves even after one springs. `trapStack`, `stackStops` and
`walkTrapStack` (`trap-rules.mjs`) hold the order and the stop rule;
`runTrapCheck` answers `{outcome, results}`, its `outcome` the first trap's. A
trap in the list the walk never reached that the sweep found is reported on a
sweep card of its own.

**A place's trap things are the third source.** A trap Item dropped on a
place becomes a trap thing in the place's list (`lib/place-things.mjs`).
`thingPlacement` makes it a placement of kind `thing`:

- It is measured through the Region linked to its place, as a zone is.
- `known` is the inverse of the thing's `hidden`.
- The state and both lock ledgers live in the thing's `state`.
- `write` re-reads the list at the write (`updateThingOn`).

`livePlacements` lists the armed trap things of the places under the token
after the zones, each place once, through the first of its Regions the token
stands in. A thing halts nothing. `allPlacements` lists every trap thing of
each linked place, so the sweep and the Trapbreaking dialog reach them.

A thing's `uuid` is the place's uuid, `::` and the thing's id. It is a string
key that `fromUuid` never resolves. The trap markers draw walls and zones only.

**The figures are imported and each says what happens without it.** They are
keys of the `formation` document, read through `trapFigures` and `pitFigures`
(`trap-rules.mjs`): `searchReachFeet` and `poleSearchReachFeet` (a window each
of `searchProse`), `poleLeadFeet`, `trapTriggerDie`, `trapTriggerOn`,
`trapbreakHastyBotch`, `trapbreakMethodicalBotch` and `trapbreakMethodicalBonus`
(`trapProse`), `trapbreakReachFeet` (`actionProse`), and `pitSpikeCount` and
`pitSpikeDie` (`pitSpikeProse`, JJ ch. 8), with the pit's per-depth die the
existing `fall` table (`fallFigures`). A Judge edits any of them in the Ruledata
Browser; the trigger band is also a field on the trap, and a cell's size is in
Scene config → Grid. Not imported:
- **no search reach**: only the front rank searches, and only the trap the
  party crossed. A pole with no reach of its own searches as
  a bare searcher does.
- **no pole lead, or no rank depth**: no pole probes.
- **no trigger die, or no band** (the trap's own `triggerOn` is null to read
  the imported one): nothing is rolled and nothing springs, and the card is
  posted with the search rows alone (`runTrapCheck` answers `byHand`).
- **no trapbreak reach**: only a trap the party's token touches is offered, and
  the dialog shows no reach line.
- **no botch band**: that mode never botches. **No methodical bonus**: it
  adds nothing.
- **no `fall` table**: a pit derives no damage;
  **no spike dice**: a spiked pit deals the fall alone.
  A typed damage formula owes no figure. The cards add no line for any of these.
  The trap sheet (`trap-sheet.mjs`) keeps its lines and blanks the figure: the
  Pit damage line stays with a depth and shows no dice for a part not imported,
  and the In force line shows the band in force (the trap's own, else the
  imported one), blank with nothing behind it. Each line's tooltip is built at
  render from the world's figures, each with the page `citeOf` gives for the
  `formation` table it was read from and the shipped chapter reference where it
  gives none (a Judge's override, a part not imported); a part not imported is
  its reference alone.

**The trap sheet's frame.** The form part's root is the sheet's one scroller
(`scrollable: [""]`, with the frame capped to the viewport and `.window-content`
a flex column in `styles/formation.css`), so a changed field's re-render keeps
the offset; the window therefore leaves the shared `acks-extras-scroll` class,
and opens at its canvas width scaled to the seat's type size
(`_initializeApplicationOptions`). The level strip says its state in text: a
caption beside it (level on screen, count filled), `aria-current` on the step on
screen, and each step's own words for assistive technology and its tooltip. The
trap zone's behavior config labels its State choices with the `traps.state`
words and its `known` field under `TRAP_ZONE.FIELDS`.

**Ranks are the column's as it stands on the map.** `runTrapCheck` and
`sweepForTraps` read the sequence from `laidOrder` (`formation-model.mjs`), not
from `marchingOrder`: each member's rank and file are the seat of its first body
in `columnFor`, so a blank square and every body of a stack take their ground,
and a file a wall squeezes out stands a rank back, which puts it a rank later in
the sequence and farther from an area effect. With no party token on the map, or
on a scene that lays no column, `laidOrder` answers `marchingOrder`
unchanged. `marchingOrder` is the published contract and is not read for this.
A rank's depth in feet is the imported `rankIntervalFeet` where the scene is
spaced (`columnFor`'s `rankFeet`), and the scene's own cell in feet where it is
not (an unspaced column lays one body to a cell), and null where the scene says
no cell size: `laidOrder`'s `rankFeet`. It sets how far a searcher's rank takes
from its reach (`searcherReachFeet`), how many ranks a pole's lead is, and which
bodies an area effect takes: those whose distance from where it went off, in
ranks of that depth, is within the radius (`victimsOf`). With no depth an area
effect stays on the rank it sprang in, and only the front rank searches.
Distances to a trap are measured in the scene's feet (`sceneFeetPerCell`); a
scene with no cell size measures none.

The first throw inside the trigger band ends the sequence. At combat speed the
party loses both the pole and the hasty search, which is exactly what RR p. 263
says it loses. A pole-sprung trap catches nobody within its own square — that is
the point of the pole — but an area effect still reaches back for the bearer.

Everything is whispered to the Judge, including a trap the party crossed
untouched: knowing the corridor was clear is how a Judge tracks a trap that is
still armed, and saying it aloud would give away that there was anything there.

Damage is **computed against the throw and then reported, not applied**. What a
made save is worth is a field on the trap, because the book's traps disagree: a
collapsing ceiling halves, a deadfall is dodged outright, a portcullis grants a
choice of side and no mitigation at all. An attack that missed deals nothing
regardless. The card carries the number the victim actually took — reporting a
damage line beside a missed attack is worse than saying nothing.

Applying it is still the Judge's, on the precedent the door helper set: a botched
bash returns its point of damage and leaves the writing to a human.

**Trapbreaking is a dialog, and its target is chosen.** `trapbreak-app.mjs` asks
three questions — who is working on it, which trap, and by which column of the
table — and shows the throw before anyone spends a round or a turn on it. The
target list holds only traps within the imported reach (`trapbreakReachFeet`,
RR ch. 6 combat actions; applied to both columns by this module) that the party
has FOUND, because
offering an unfound one announces it; a Judge additionally sees the unfound ones
in reach, with a control to mark one spotted for a discovery made some other way
than a throw. Players open the same dialog from the party sheet whenever one of
their characters could actually make the throw, and their attempt is declared to
the Judge's client the way every other player action is.

**The Trapbreaking dialog.** One window stands per party and character
(`trapbreakWindowId`); a second opening of the pair fronts it, and choosing
another character in the form hands the choice to that character's window. The
title bar names the party and the character. The window draws again, debounced,
on a write to a wall, a region or its behavior, the party token or the party
record, the place's flags, or the member's record, items and effects, and takes
those hooks off when it closes. The body scrolls and the footer (Re-arm beside
Work on it) is a part of its own; the width is the canvas width scaled to the
type size.

- **Seats.** `disarmGate(placement, actor, mode, {judge})` is the one gate, read
  by the dialog and enforced by `attemptDisarm`. A player is blocked by the
  first of `disarmRefusals`, and the window shows the reason. A Judge (`judge`
  is the declaring user's, `judgeDeclares()` in the dialog, never `game.user.isGM`
  inside the throw, which a player's relayed request reaches on a GM client) is
  warned of `SOFT_REFUSALS` (no thieves' tools, a failed hasty try at this
  level) and blocked by the rest, hasty without the skill among them (the hasty
  column takes no Adventuring throw). A turn plan entry a GM locked
  resolves with `judge`; the player's request path never sets it. Ruling:
  "2026-11-19 — The Trapbreaking dialog is one window per party and character".
- **The figure.** Needs is the character's throw less the Judge's modifier,
  never below `dieFloor()` (the general automatic-failure rule, `lib/throws`), and
  lowered to the automatic-success face for a skilled thrower; with nothing
  imported the target alone decides. It is blank, its tooltip the page alone,
  where the throw is unread. Each part keeps the page it cites. The Judge's
  modifier is typed on any seat that opens the window and rides that seat's
  throw: a player's request carries it as `extra` (a finite number, else 0, read
  on the Judge's client; `judge` is still never carried), and the field's tooltip
  on a seat that is not the Judge's reads "Typed on this seat".
- **The reach and the list.** The reach shows its imported figure with the page
  it was read from, else blank with the page alone; with none imported a trap
  lists as touching. A trap thing lists as "Trap · <its place>", a wall as "Wall
  trap", a zone as "Trap area"; a Judge also sees the unfound ones, marked.
- **The state line.** The character's own failed hasty try at this trap (the
  level it failed at), or that there is none; the page is in its tooltip.

## Obstacles and conditions on a place

An obstacle is a natural trap that lives on a place: a Judge, or a seat that
owns the place, drops a Hazard onto it (§The Region window's Place row), and when the party walks in the Judges are shown a card with a
Begin button that opens the crossing of that obstacle. A place's list of things
is lib's (`lib/place-things.mjs`; its shape and its `kindOfDrop` table are
`docs/lib`'s); formation registers three kinds into it, once at init
(`registerHazardThingKinds`, `hazard-things.mjs`): `trap`, `obstacle` and
`condition`. A trap thing is the third trap source described under "Traps"
above, and traps, obstacles and conditions stack on one place without limit.

### The Hazard item and its compendium

The `acks-extras.hazard` Item sub-type (`HAZARD_ITEM_TYPE`,
`data/hazard-data.mjs`) is one obstacle or one condition.

- **Two fields.** `key` and `description` (an HTML field, declared in
  `module.json`'s `htmlFields`). `key` is a string with a choices function, so
  the labels localize when a sheet renders; it may be blank, a hazard not yet
  chosen, which no kind accepts.
- **No figures.** Length, gap and depth belong to a place's own thing (its
  `params`), so one Hazard serves places of different sizes. Scene search's keying rail edits
  them (`docs/scene-search/MODEL.md`, "The Crossing fieldset").
- **The keys** are `hazard-keys.mjs`, which holds no Foundry global so the pack
  builder reads it under Node. Nine obstacle keys: the climb obstacles in
  `OBSTACLES` order, then `jump`, `swim` and `squeeze`. Six condition keys:
  `ropeFixed`, `noRunUp`, `precarious`, `waterCold`, `waterRough` and
  `waterFast`. A condition is present or absent. `hazardGroupOf` says which
  group a key is in; the labels are the crossing's own where it has one.
- **The sheet** (`hazard-sheet.mjs`, `templates/formation/hazard-item.hbs`) is
  an `ItemSheetV2` inside the scroll contract: name, picture, a Kind select
  (a blank option, then the obstacles, then the conditions) and the
  description. It submits on change and holds no number field, so it never
  re-renders under a half-typed figure. A viewer without edit rights gets the
  fields disabled and the description enriched, since a prose-mirror has no
  `disabled`.
- **The compendium** `hazards` holds one item per key, built by `buildHazards`
  in `tools/pack-data/formation.mjs` (the id is a hash of the key, the icon a
  core one, the description empty), in the folder ACKS II — Extras → Hazards.
  The pack's ownership is Observer for players and Owner for assistants. A
  compendium index carries no `system.key` (core's default index fields), so a
  ref's key is always read from the document.
- **What a Hazard seeds** (`hazard-logic.mjs`). `crossingSeed` answers one
  entry per obstacle thing in a list: its `kind` and a `setup`, made of the
  thing's `params` read through the crossing's own `SETUP_FIELDS` (a blank or
  refused one is absent) and the union of the list's conditions, each kept only
  where `KIND_SETUP_KEYS` says the kind reads that key (`CONDITION_SETUP` maps a
  condition to its setup key and value). A thing whose ref the resolver does
  not know, or whose kind is not `obstacle` or `condition`, is skipped.
  `seedFromPlaces` reads several places' lists as one. Beside the figures a
  thing's `params` may name a pick (`PICK_KEYS`): a squeeze's `shape`, only
  `chokepoint` or `squeeze`, and a swim's `penaltyPick`, only one of the picks
  the caller lists (`penaltyPicksOf`: none, larger, and each imported step as
  the string the party sheet stores), with `penaltyLarger` riding on a pick of
  larger. `pressBegin` builds that list from the imported steps at each press,
  so a step the world no longer imports seeds nothing. A pick not listed, and
  every other value, is absent and never defaulted. A swim's `movement` and
  any kind's `judgeMod` are never carried, so a crossing begun from a card
  opens on `beginCrossing`'s defaults for them. Only the numeric figures
  (`PARAM_KEYS`) appear on the card.
  A test parses the party sheet's crossing template and holds
  `KIND_SETUP_KEYS` to the controls it offers for each kind.

### The Region window's Place row

A row on core's own Region window, added by `installRegionPlaceRow`
(`region-place-row.mjs`; the logic that needs no Foundry is
`region-place-logic.mjs`) for every seat that owns the Region
(`region.isOwner`). It sits under the Name field on the Appearance tab, and is
rebuilt on every render of the window, since ApplicationV2 replaces its parts.
`placeRowOf` decides what a seat is shown, from the seat's Foundry tests on the
linked place (`LIMITED` to open, `OWNER` to own) and its Actor-create right:

| Seat and place | Name | Counts | Drop zone |
|---|---|---|---|
| The Judge | the picker | every thing | yes |
| Another seat, a place it owns | its name as text | the things not marked hidden | yes, with a line saying a dropped trap is hidden and is not counted |
| Another seat, a place it can open but does not own | its name as text | none | none |
| Another seat, a place it cannot open | "A place you cannot open" | none | none |
| Another seat, no place linked | the none stand-in | none | only where the seat may create Actors; its words add that one is made |

A seat that is not the Judge's has no picker and no make-a-place button, its
caption is a `<span>` since it names no control, and `thingsShownTo` is what
leaves a hidden thing out of the counts and their tooltips, a trap being stored
hidden. What the Judge's row holds:

- **The place picker** (`placePickerOf`, also the District behaviour's row):
  a select of the world's places with the Region's own selected, and a button
  that makes a place for the Region. A change is written at once through the
  location feature's own api (`linkRegion`, `unlinkRegion`,
  `createLocationForRegion`), since the window's submit knows nothing of the
  link. A seat that is not the Judge's is offered only the places it can open.
  The District behaviour's row mounts on the behaviour window's own
  editability (`app.isEditable`), not on the seat's role, so a window the seat
  cannot edit gets none.
- **A counts line** (`countsOf`): how many traps, obstacles and conditions the
  place holds, each count's tooltip naming the things. Other kinds of thing are
  not counted.
- **A drop zone.** `dropOnRegionPlace` resolves the dragged document and asks
  the one `kindOfDrop` table what it becomes. A drop no kind accepts writes
  nothing and warns in words (`notItem`, `blankHazard`, `notAccepted`). With
  no place yet the Region is made one first, quietly: the place's sheet does
  not open and the link is written with `render: false`, because a render
  there would take the Judge's unsaved edits in the Region window. A Hazard is
  accepted by `acceptsObstacle` or `acceptsCondition` by its key's group, a
  trap Item by `acceptsTrap`. `thingOfDrop` builds the thing: `ref` is the
  dropped document's uuid (the thing points and never copies), a trap starts
  hidden, an obstacle's `params` start blank, and `point` is where a map drop
  landed, null for this row.

The same module takes a drop on the map. `dropOnMapPlace`, called from the
`dropCanvasData` hook on every seat, puts the thing on the first place whose
area holds the point (`placesAround`); with none, on the smallest Region over
the point that has no behaviors and no place, which is made a place as above,
point set; with no such Region, the Hazard warns `noRegion` and nothing is
written. The hook leaves a trap drop to the wall assignment (`trap-walls.mjs`),
which calls `dropOnMapPlace` with `includeTraps` where no wall is near, and
where the wall is one the dropping user may not write: `canTrapWall` asks
Foundry's own test with the data the write carries (the trap layer's flag),
since core answers true for a Player handed none. The hook always answers
true, since its work is async.

**A drop from a seat that is not the Judge's is relayed** (`placeDrop`).
`dropOnRegionPlace` and `dropOnMapPlace` send `{itemUuid, regionUuid}` or
`{itemUuid, sceneId, x, y}` to the handler `formationPlaceDrop` and answer an
empty list when it was sent and not refused, null on a refusal. On the Judge's
client `placeDropRelay` takes the attested sender, reads only those keys, and
works in order: the item resolves and the sender may at least open it; the one
kind table accepts it (else the drop's own refusal); the place is resolved
there, never taken from the payload; and the sender must OWN the place that
holds the drop. Where no place holds it, a place is made only for a Region the
sender owns and only where the sender may create Actors, quietly as above and
opening to the table (`placeOpensToTable`). `addThingTo` then writes the same
thing a Judge's drop writes, a trap hidden. A missing place and a place the
sender does not own answer one refusal, `none`, which the seat words as it
words bare ground: `REGION_PLACE.refused.noRegion` for a hazard on the map,
`noPlace` in the Region window, and the trap drop's `traps.dropNoWall`.

### The entry card and its seeding

`runEntryStep` (`hazard-entry.mjs`) runs inside the party-token move's
`afterMove`, after `runTrapCheck` has resolved the sweep and every armed trap
with its own cards, so the Judges' card is the move's last act. A failure in it
is logged and never costs the move its trap answer.

- **Which places.** `placesUnderParty` lists the places linked to the Regions
  core says the party token is in (`token.regions`), in the scene's Region
  order, each once, as `{uuid, name, things}`. The party actor's flag
  `placesUnder` holds the uuids the last move left. `newlyEntered(now, before)`
  is the difference, so a place left and entered again posts again, and a move
  within a place posts nothing. The flag is written only when the list
  changed, in every travel mode.
- **A halted move posts nothing and writes nothing.** `moveHalted` reads
  `runTrapCheck`'s answer: a result whose placement is a wall that was found or
  sprung (`stackStops`) stops the party. `runEntryStep` then returns before it
  reads or writes `placesUnder`, so the place the party was pulled back from
  still counts as new when it gets there. A zone or a trap thing never halts.
- **Journey and settlement mode** begin nothing: the flag is kept current and
  no card is posted.
- **The card's rows** (`entryModel`). A place appears only if it holds an
  obstacle. An obstacle thing whose ref is not a known Hazard of an obstacle
  key is no obstacle and has no row. Conditions are listed once each as chips,
  and a condition is marked hidden only when every copy of it is. Hidden
  obstacles and conditions are listed and marked, since the card is the
  Judges'; trap things are never listed. A row's figures are the params its
  kind's setup reads (`figureKeysOf`, in the params' own order), each as the
  thing's own value read the way the party sheet's form reads it, or null where
  blank. A swim reads none of the three, so a swim row shows no figure.
- **The card** (`entryCard`) is lib's roll card, posted by `postToJudges`: one
  card at most per move, whispered to the Judges. It has column headings
  ("Obstacle", "Figures", "Crossing"), a section per place, and a row per
  obstacle with a Begin button, the figures labelled ("Length 40 ft · Depth —",
  a blank one a dash), and a "Hidden from players" mark on a hidden row or chip.
  A figures cell's tooltip names which params the row's place types and the page
  the crossing's own setup already cites for that kind (`FIGURE_REFS`).
- **Begin** (`pressBegin`, bound by `bindEntryCard` on a GM's seat only; a press
  from another seat is refused `seat`). The Begin button names the place and
  the thing's id, since ids are per place (`thing-1` twice is normal) and
  `seedForThing` addresses each as its place and its id together.
  - **It re-reads the places at the press**, not at the card. A party that has
    left the place is refused `left`; a thing that is gone or is no longer an
    obstacle is refused `gone`; journey and settlement mode warn and refuse.
  - **The seed is every condition of every place the party stands in at the
    press**, unioned, so a condition on one place reaches an obstacle on
    another, each kept only where the kind reads it. `beginCrossing(formation,
    kind, {seed})` takes only the setup keys the kind reads, each through its
    `SETUP_FIELDS` reader, merges them over the defaults in the same single
    write that opens the crossing, and never lets the seed reach `id`, `kind`
    or `members`. Nothing re-reads a place after Begin.
  - **Over an open crossing Begin asks the Judge to End it first**: a confirm
    dialog ("End and begin" or "Cancel"). Cancel writes nothing. After the
    answer the open crossing's id is compared with the one the question was
    asked over, and a change refuses the press (`changed`); otherwise the
    places are read again, the old crossing is ended (`endCrossing`) and the
    new one begun. A refusal by `beginCrossing` warns and begins nothing.
  - A crossing that begins opens the party's sheet.


A door is a wall with `door > 0`; everything beyond Foundry's own open/closed
state is the `door` flag under `flags["acks-extras"]` (`doors.mjs`,
`doorState`): `kind`, `spikes`, `wedged`, `evil`, `jammed`, `batteredTurns`.
`setDoorState` writes only the keys it is given, which Foundry merges into what
is stored, so a write to one field keeps the rest, a stored `kind` no row
answers to included.

**Every door figure is imported.** The door grid (RR p. 266) is the `formation`
document's `doors` rows, `{ordinal, label, batter}`, and the bash paragraph (RR
p. 267) is nine figures beside it: the Strength factor, the pair, crowbar and
size (up and down) terms, the spike penalty and limit, the botch band and the
rebound damage, all magnitudes whose signs are the procedure's. `doors.mjs`
reads each through `formationValue`, and a figure not imported reads null; no
value stands in for it (DECISIONS, "An unimported door figure leaves bash or
batter blank"). A door's stored `kind` is a row's key, `<ordinal>:<label>`
(`doorKey`), since two rows share a label; a name no row answers to, an older
stored kind included, reads as unset, and a door with no row picked has no
batter.

**The dialog edits the door's record.** `door-app.mjs` is GM-only (the
`acksDoor` scene tool, Scene controls → Walls). Its form submits on change; the
construction select, which lists the imported rows after an unset choice that
leads and is selected until a row is picked, and the **Evil** and **Jammed**
checkboxes are written through `setDoorTraits` to `kind`, `evil` and
`jammed`, and only when the submitted value differs from the stored one, so the
rolling options (crowbar, size, Judge's modifier) never touch the wall. The
render that follows re-reads `doorState`, so the batter figure follows the
construction. `evil` and `jammed` are records for the Judge; no figure in the
dialog changes with them.

**The door window is one window per door.** Its id is built from the scene and
the wall (`doorWindowId`), so two doors open two windows and opening a door
that is already open fronts its window (`openDoorApp`). The body part is the
scroller (`scrollable: [""]`, so a draw keeps its place) and the footer, Batter
and Bash it, is its own part pinned under it; the width is the canvas figure
scaled to the seat's type size and every other size is a ramp step or an em.
**The basher is the selected token, read when the window draws.** The window
names that token's actor, keeps it for its presses, and draws again on
`controlToken` once the selection settles, when the controlled token is not the
one it drew. A press acts for the basher the window showed. A selected token
with no actor, or a creature with no Dungeonbashing throw, is refused on the
window (`refuse.noThrow`) with Bash it disabled; with nothing selected the
name says so and nothing is refused. **The partner list is the basher's party**:
the other members of the formation that holds the basher (`partnerActors`),
who can work now, when that formation's recorded scene is the door's scene or
none is recorded; a basher no party holds has none. A partner named in the form
who is not in that list at a draw or a press is not applied. **Every figure and
part has a tooltip of its own.** The needs figure joins its parts with the
actor's own numbers and a page; each part names where its figure came from (the
character's own throw, RR ch. 3; a term's count times its imported figure with
the page the import recorded, `citeOf`, else RR p. 267; the Judge's own
modifier). Each term reads as what it does to the number needed, so the throw,
then the terms, add down to the needs figure; the spike count reads the most a door holds with its page; the
construction and the batter figure give their grid row and the page (RR p.
266). Where the throw is not ready the needs stay blank, Bash it is disabled
and the tooltip is the page alone, with no message. The picture frame shows the
door glyph from the game-icons-net module by path (`blacktransparent/wooden-door.svg`
as a mask, so it takes the seat's ink) and is not drawn when that module is
inactive; no book picture is cut for it (ROADMAP: the importer has no register
for a picture a surface other than an actor or a scene reads).

**The bash target is the basher's own throw.** `bashThrow(actor)` is
`resolveCheck(actor, PARTY_CHECKS.dungeonbashing)`: its target, and `skilled`
as the proficiency. An actor with no such throw (no token, or a creature whose
sheet carries no Adventuring figure and holds no such skill) has no bash,
`{ok: false, reason: "noThrow"}`; the character's figure is never lent. A pair
throws at the basher's own target, with the stronger of the two Strength
adjustments and the pair term, and nothing else of the partner's.

**A bash plan applies the terms in play.** `bashPlan` adds a part for each term
whose input is in play: Strength for a modifier that is not zero
(`bashStrBonus`, the one reader of the factor, which the party check and the
squeeze's push also call), the pair term with a partner, the crowbar's when
ticked, a size term by the sign of the steps, and the spike penalty for each
spike past the first. A term in play whose figure is not imported, and the
botch band and rebound every bash needs, are named in `missing`; with any, or
with no throw, the plan is not `ready`, `needs` and `hopeless` are null, and the
window leaves needs blank and Bash it disabled, with RR p. 267 in the tooltip.
`bashDoor` throws nothing from such a plan and answers `{ok: false, reason:
"missing", missing}`. `needs` is the lowest natural result that succeeds: the
target less the modifier, no lower than the die's floor (`dieFloor`), and no
higher than a proficient basher's automatic-success edge. `hopeless` is true
only where the best natural result cannot reach the target and an automatic
success cannot either.

**The natural die is read first.** A basher holding the skill whose natural
result is the automatic-success edge succeeds, and a natural result at or under
the automatic-failure edge fails, whatever the total (`lib/throws.mjs`, absent
until imported; `rollCheckFor` reads it in the same order). Otherwise the total
against the target decides.

**A bash botch is reported, not applied.** A failure whose natural result is in
the imported botch band is a botch; `bashDoor` posts one card whose second line,
"Damage to {name}", carries the imported rebound as `damage`, with a note that
it is reported, not applied. A natural result in the band whose total reaches the
target is a success and costs nothing. Nothing is written to the basher's sheet,
as for a trap (see Traps above).

**A batter spends its time.** `batterPlan` reads the picked row's batter
`{count, unit, tool}`, a count of turns or rounds with the tool as the import
words it, and answers `noRow` for a door with no row picked (the window shows the figure
blank and Batter disabled) and `tooSolid` for a row whose notes give no time. `batterDoor` opens
the wall (`ds: 1`) and charges the plan's `rounds` through
`advanceRounds(formation, rounds, { reason: "action" })` to the formation
holding the basher (`getFormationForActor`); a count of turns is `count` times
the rounds to a turn. With no basher selected, or no formation holding them, the
door still opens, no clock moves, and the notification says so. Whether the
party holds the tool is the Judge's call. Spiking a door past the imported limit
is refused, and with no limit imported nothing is hammered.

**A secret door is shown by one write.** `revealSecretDoor(wall)` sets a secret
door's `door` to an ordinary door and writes nothing else, so `ds` and every
flag stay; it answers `{ok, revealed}` or `{ok: false, reason}`, writes only on
a GM client, and leaves an ordinary door alone (published as
`api.formation.doors.revealSecretDoor`).

## Detaching a member

A formation travels as one token. Two things take a member out of it, and both
run through `deployment.mjs`: a **combat**, which deploys everyone who can
fight, and a **detach**, which sends one member out deliberately — the scout
easing down the corridor while the party waits.

A detached member never leaves the formation. Marching order, roles, lights,
rest and the turn clock all keep counting them. What changes is which token
carries their vision and their torch: their own token is synced from the actor
like any standalone creature (`lib/token-sync.mjs`), and `bearerLights`
finds their light in the formation's record. The column meanwhile drops
that bearer's light (§The column, Lights), and the party token stops borrowing
their eyes — `syncPartyTokenVision`
gives the party token its best *remaining* member's sight.

Leaving a member behind (`toggleMemberLeft`, which drops their token where the
party stands or recalls it) is likewise an owner's declaration, relayed as `leftBehind`; during a fight it records the decision and leaves the canvas to the fight's end.

A member's own token can stand on another scene than the party's: core moves
it there through a `teleportToken` Region (docs/lib/MODEL.md, "A token moved
to another scene"). The record names the token by `deployedTokenId` and its
scene by `deployedSceneId`, which a deploy writes. The deploy creates its
members' tokens in one batch under ids it mints and keeps (`keepId`), and
reads each returned token back to its member by that id, never by its place
in the batch. A stash (`tokenData`) is placed only for the actor it names
(`memberStash`, `formation-model.mjs`); a member holding another's is placed
from their own actor's token, by a deploy and by a restore. The primary GM's
`deleteToken` hook hands both to a successor of the same actor
(`followMemberToken`, `deployment.mjs`), and moves a detached member's anchor
to the arrival, since the leash measures walking and a teleport is none.
- The leash (`findDeployedMember`), the re-anchor and the recall find the
  token on its own scene. The recall deletes per scene, and the party
  re-forms where a body stood on the party's scene.
- What a combat and the environment sync read (`deployedTokens`) is the
  party's scene alone. A combat leaves a detached member on another scene
  out ("The leash", below).
- A stack's bodies are the group's (docs/lib/GROUPS.md, "A deleted body, and
  a moved one"), and the recall gathers them from every scene through the
  group's own `recall`.

### The leash

A detached member may not get further than **one round's movement**
(`system.movementacks.combat`, which the system derives as exploration ÷ 3) from
where they stood the last time the party token moved. At that limit they wait;
the party has to catch up or pass them before they can push on again.

This is what lets a scout exist without breaking the clock. Dungeon turns are
driven by the party token's movement, so a scout free to range the whole level
would spend hours of game time that nothing counted. Tethered to a round, the
point man is where the rules put them — just ahead, within earshot — and the
party token remains the only thing that spends time.

The limit is a **distance from the anchor**, not a spent budget: pacing back and
forth inside the circle is free, because it gets you no further ahead. That also
means any client can evaluate it from state it already has, with no running
total only a GM could write. `preUpdateToken` cancels a breaching move outright
rather than snapping the token back afterwards. The GM is warned but not
stopped — they decide where things end up, and hard-blocking them would make
repositioning a scout impossible without recalling them first.

Combat takes over a detached member rather than fighting with them: joining a
combat clears `detached`, so the leash does not constrain a fight. A detached
scout is also explicitly *not* treated as "already deployed" when the party
enters combat — they are exactly who walks into one, and the rest of the party
must still deploy around them.

A combat records whom it took over: `deployedCombatId`, on every member it
deployed or took over (`combat-bridge.mjs`). Its end gathers those members and
no one else (`gatheredBy`), with or without the record's `combat` flag, and
another combat's end gathers none of them. A member taken over by a combat no
longer in the world is gathered by any combat's end, since no client heard its
own, and at the party's next move or deploy. A record without the field
reads a member on the map with no detach and no leave as taken over by the
party's running combat (`takeoverOf`).

The party is fighting while some combat in the world holds a combatant whose
token is a body of a member a combat took over (`fightingIn`; a body is
`standsAs`, `deployment.mjs`). A party tied to a fight it is not fighting —
every fighter toggled out of the tracker, or its combat deleted where no
automation window heard it — reforms at its next move, deploy or Form Up
(`reformIfOver`). On a move it reforms where the token stands and the move is
billed as dragged; on a deploy it reforms as a combat's end would, then deploys
afresh; on Form Up it reforms as an end would, then takes the saved order. A deploy, a heard
end and a heal of one formation run one at a time, each on a fresh read
(`oneAtATime`).

The party token is the combat's switch, both ways. Added to a combat, it
deploys the party. Added again to the combat the party is already fighting in,
it gathers the party: the new combatant and the combatant of every body a
combat took over leave that combat, then the party reforms as that combat's end
reforms it (`gatherFromToken`) — members recalled, the party token shown, the
encounter itself left to the GM. Added to a different combat while the party
fights, it is removed and the GMs are whispered the encounter's name.

A deploy acts only for the token the record links (`isLinkedPartyToken`); a
flagged copy added to a combat keeps its combatant and the GMs are whispered
that nothing was deployed. It decides who fights from the bodies on the scene,
not from the markers: a member whose recorded token no longer stands on any
scene (`hasStaleDeployment`) has the marker cleared by `recallMembers`, which
keeps the stash, and is deployed like anyone else. The combatant list is built
before anything that takes the party over is written; with no combatant to
create, the GMs are whispered `combatNoCombatants` and the record, the party
token and its combatant are left as they were.

Two members are out of the fight (`outOfTheFight`): one the party left behind,
and a detached member standing on another scene (`standsElsewhere`,
`deployment.mjs`). A combat on the party's scene does not take them over: they
keep `left`, or `detached` and their anchor, and get no combatant, so no
combat's end gathers them.

## The journey

A formation is in one of two MODES (three with the city, below), and **a SCENE
may name which one applies on it**: the battlemap setup tool writes
`mapSystem` into the scene's own record, and `adoptSceneSystem`
([travel.mjs](../../scripts/formation/travel.mjs)) switches a formation to it
when its party token lands there, when the declaration changes underneath it,
and when the scene's grid distance or units change (`sceneScaleChanged`), the
two things the map's scale is read from. A scene that declares nothing is read from what it shows
(`inferredTravelSystem`, §Movement → turns): a mile-scale cell is a journey
map, a district a city, and a map with neither changes nothing — a party
mid-march crossing an unlabelled feet-scale map keeps its march. The
vocabulary is shared, not copied (`lib/vocab.mjs` `TRAVEL_MODES`); what the
declaration means to a map is `docs/battlemap/MODEL.md`.

Delve is everything above; **journey** is the same drag billed in miles. The
record is a `travel` subtree ([travel.mjs](../../scripts/formation/travel.mjs))
holding the country the party is crossing (§The country: the map's reading,
the Judge's word over it, and what the record declared), the day's
weather, the hex it believes it is in, where the hour comes from
(`travel.hour`: the clock, or the Judge's word for day or night), the DAY
BOARD — one day-kind (dedicated march, forced march, camp) plus the ancillary
hour slots the wilderness rules budget, a forced march consuming all of them,
each slot carrying whether it has been resolved (`day.done`) — and an
append-only, capped log of finished days. The slot count is read, not shipped:
`ancillarySlots()` is the `travel` document's imported `ancillaryHours`
(`expedition` table, RR p. 272) cut into `SLOT_HOURS`, and a fresh day is made
with that many. With the hours not imported a fresh day carries no slot, and
the day board draws none, whatever the stored day holds, and leaves a blank
marker in their place. A stored day keeps the slots it was made with: `done`,
the slot index guards and the board follow the stored array's length. Each
slot's tooltip names where the count came from (the page `expeditionCite`
gives, or the Judge's override); with the hours not imported it carries the
slot hint alone.

[journey.mjs](../../scripts/formation/journey.mjs) is the engine. A party
token moved on ANY scene measures its path through `scene.grid.measurePath`
in the scene's own units — hex steps on a hex grid, the straight line
elsewhere — and `lib/distance-units.mjs` turns that into miles; the step
count of the same measure is the hexes the drag crossed, and the per-hex
cadence and the day tally (`day.hexesEntered`) count each of them, while the
trace names only the hex the drag ended in (`spendJourneyMiles`, `crossings`).
Miles become hours at the readout's miles-per-hour (the party's slowest UNSCALED base,
times terrain, road and weather, one factor per line, times the day-kind's
pace; a camp day prices at the march pace so its travel slots can be walked),
and hours become world time: `advanceJourneyClock` moves the calendar by the
seconds walked and burns lights and tracked spells by whole turns
(`burnTurns`, shared with the turn engine), carrying the remainder in
`clock.journeySeconds`; the rest and winded counters and the dungeon's
wandering throw stay the delve's. ONE record patch per drag writes the trace
(on a hex scene the hex named from its grid offset, the map's reading of the
country there cached as `travel.map` (§The country), the road step and its
winding — `traceStep`, pure; off a hex grid the reading alone) and the
spend (`travel.day.{miles, hours, cadenceCarry, carrySeconds,
secondsAdvanced}`, `spendMarch` in [march.mjs](../../scripts/formation/march.mjs),
pure) together, so a drag that dies half-way leaves nothing half-written. The
day's `hours` are the march's alone: a search hour marks its slot done and runs
the clock (`spendSearchHour`) but never counts against the march.

**The day is budgeted in hours**, not hexes: `dayBudget` is the day kind's
pace hours plus one for every ancillary slot given to travel (`marchBudget`),
and `dayIsSpent(day, budget, {dark})` (`marchIsSpent`) is true when those
hours are walked or the step just taken was after dusk. `journeyNight` reads
`travel.hour` against `clockReading().dark` through the same `isNight` the
city uses; a world with no calendar reads as day unless the Judge says
otherwise. **End day** moves the calendar to the next dawn (`untilNextDawn`),
falling back to a flat day less what the day already advanced, and logs the
miles and hours actually walked. It makes no navigation throw: the next day's
is made at its first step off a road (§The navigation throw).

**The march's figures are imported.** A pace's hours and the miles a day a
party's speed is worth come from the `travel` document's `expedition` table
(Expedition Speed, RR 272; [lib MODEL](../lib/MODEL.md), "Expedition figures"),
and nothing ships beneath it. With the table absent the readout's
miles-per-hour and miles-per-day are null, `marchBudget` and `dayBudget` answer
null hours and miles, and a day is never spent by hours it cannot count (the
dusk still ends it). The journey still tallies the miles a drag measured; it
advances no clock for hours it cannot price. The strip shows a dash and "Not
imported" where it would show the speed, the budget line is dropped, and the
day-close offer names only what was walked. The speed's tooltip lists the
ratio and the pace's hours with their page.

**The encounter cadence is the imported one.** `cadenceOf` reads the
miles-per-hex figure of the territory the step arrives in (§The country) from
the registered `encounterFrequency` (`cadenceMilesFor`): a grid whose cell is
that figure within one percent
counts a crossing as a unit; any other grid counts miles off and owes a unit
every so many (`day.cadenceCarry` holds the remainder); with no figure
registered nothing is priced and the strip's next-throw cell stays blank. Each unit fires
`acksExtras.hexEntered` (`{formationId, sceneId, hex, ground,
encounterTerrain, territory, lost, cadence, night, throwOwed}`, after the
record patch and before the throw) and then, under the `travelEncounters`
setting, the hex throw — unless the Encounter Zones under the party say
otherwise (§The encounters, "Zones on a journey"). **Next hex** is the Judge's override for a journey
with no map: `nextHex` spends one cadence unit with a typed label through the
same path and owes the day's navigation throw as a drag does, and `enterHex`
stays the trace-only writer. `hexContext`, read at the party's true position
(§Lost), is what the stocking seam reads (§A hex's stock).

**Pause is live on a journey.** `clock.pausedBy === "judge"` is the Judge's
own flag, separate from the mode; a paused party's drag re-anchors
`clock.lastPosition` and bills nothing. A record that carries
`clock.paused` without `pausedBy` reads as unpaused on a
journey. `setJourneyMode` clears the pause and re-anchors the token position
on every mode change, so a change never bills the distance walked under the
old mode. On a mile-scale scene the party token is one cell square
(`syncPartyTokenSize`), unless it carries the footprint lock.

**The surface is the Wilderness tab** (§The frame): its head carries the
journey's own actions, then the strip reads the miles an hour and a day, the
miles and hours walked against the budget, the hex and how many were entered
today, when the next throw falls (at the cadence of the territory the party
really stands in, §Lost), the clock with day or night and the hours to dusk or
dawn, and the camp's days of food and water; the delve's turns and the
city's rate and tally take the same tiles on their own tabs. Under the strip
sit titled sections — Country (the map's readings, §The country), Points of
interest, Movement, Sky, Day, Camp — with the city's pickers in The city;
where the party is, the lost episode, what the party is shown, the navigation
throw and the Judge's word on the country on the Judge's tab; and the log on
Sightings. A player sees the strip and only the sections that carry
what the table already read: the country's cards, the sky's chips and night
band, the camp's forecast and who is suffering, the log, and in a city the
places underfoot, with the city's blocks, turns and turned-around warning on the
strip — never a reading's source or the LOST state, which is the Judge's alone.
A seat that owns a member also draws the pickers and the day board, and the
Sky and Camp controls. `acksExtras.formation.travel`
(apiVersion 19) publishes the mode switch, the day board writers, the journey's
functions, the country's resolution, the navigation record, the pure march
arithmetic and the two hook names.

**The tracker raises the day's end; the Judge answers it, and so does a member-owner's End day.** `dayIsSpent` is
asked after every drag, and on the first step that spends the budget or falls
after dusk [day-close.mjs](../../scripts/formation/day-close.mjs) puts one
question: call it a day, push on into a forced march, or not yet. It is not
ended automatically, because ending a day spends the provisions and moves the
calendar, and the day change that follows settles the ground and rolls the
sky — consequences of a
decision, not of arithmetic — and a party may always choose to press on.
Asked once: the `offered` flag is written BEFORE the dialog is awaited, so a
drag across three hexes does not stack three prompts. No day-kind change
carries the flag, so pushing on re-arms the question for the distance it just
bought — and what the day has already WALKED survives every kind change,
since the ground is crossed whatever the party decides to do with the rest of
the day. A camp day's budget is its travel slots alone, so with none it is
never spent by hours.

**A marcher's survival state bars the forced march.** The survival ladder
(`lib/survival.mjs`) lists what each rung takes away, and `forbidden(state)`
answers for a body's rungs at once. The forced day-kind asks it of every
marching member — one with an actor, neither blank nor `left` — through
`forcedMarchBar` ([march-bar.mjs](../../scripts/formation/march-bar.mjs)),
reading each member's `survival` actor flag the way `survivalStateOf` does. Every
writer of the kind asks: `setDayKind`, the sheet's day-kind select
(`applyTravelForm`) and the dusk offer's push answer (which goes through
`setDayKind` and returns `"barred"`, the day neither forced nor closed). A
refusal warns the pressing seat, naming the barred members in roster order, and
leaves the kind where it was; the rest of a submitted form still lands. Only the
Judge's seat passes `{ override: true }`, which sets the kind and whispers the
Judges the barred names; a player's override is not heard. On the sheet a
Gamemaster who picks the forced kind against a bar is asked once through a
confirm dialog, and a Cancel drops the kind from the write so the select
redraws on the day it was. A day already forced is not asked again, and the
bar is read on the change INTO the forced kind alone: the day's close is what
advances survival states (`runProvisionDay`), so a day already forced was
either cleared or overridden when it was set. `naturalHealing` is forbidden by the same rungs but has no
consumer here (no healing mechanic exists).

`closeDay` is the one closer: the Wilderness tab's **End day** pill, on the
Judge's seat and on a seat that owns a member (the `endDay` press runs on the
Judge's client, §The player surface), and the tracker's own offer all go
through it, so a day can never be ended two different ways. The offer's
dialog is the Judge's alone, and it can stand open while a seat presses End
day: `offerDayEnd` reads `dayCount` before it waits and again after, and when
the day moved it answers `"answered"` and closes nothing, whichever button
the Judge then presses, so a day ends once.

## Conveyance

Who is on what is the one attachment ([attachment.mjs](../../scripts/lib/attachment.mjs),
roles `rider` and `passenger`), which `partySpeed` reads through
`rootCarrierOf`. [conveyance.mjs](../../scripts/formation/conveyance.mjs) only
decides, and writes through `mountActor` and `attach` as a hand would. Two
things are stored beside the attachment: a member's **pin**, the actor flag
`conveyance = { pinned }`, `ON_FOOT` or a carrier's uuid, held against the
arrangement; and the group's **word**, `travel.movement.set`, which a Judge and
a seat that owns a member set.

**How the party moves is read, never stored.** `derivedMovementMode` reads what
carries the members on the march: `vessel` with every one of them aboard one,
`vehicle` with any root carrier a land vehicle, `mounted` with anyone carried by
anything else, otherwise `foot`. `movementModeOf` is the word where one stands
and that reading where none does, and `travelOf` serves it as
`movement.mode`, so the country, the readout and the flight rules read one
answer. `storedTravelOf` drops the key. The word is read from `movement.set`
alone (`movementSetOf`), and `flying` and `vessel` are the modes that stand on
it (`DECLARED_MODES`).

**A carrier counts for a member** when a player who owns the member also owns
the carrier, in the train or not, and a vehicle already under a member counts
for the whole party (`offersFor`). A member no player owns has only the second.
`offerOf` then asks whether it can take them: a vehicle not deployed, its wheels
able to enter the country (`wheelsEnter`, the gate the sheet's wheel refusals
read) and room in its hold; an animal unattached and unridden, within what it
can bear. A wagon quotes its pace with this member aboard (`carrierSpeedFor`'s
`adding`), so taking the offer cannot land them below the figure that won it. A
vessel's speed is null, its clock not being a march's: it is a member's pick and
a tile's, and the automatic arrangement never takes one.

`bestConveyance` answers the fastest, keeping the current ride unless something
is strictly faster, so a tie moves nobody; among equals an animal beats a wagon,
since a wagon's room is the party's. A member aboard a vessel stays.
`heldReason` names who nothing moves: a body that is not a person, one left
behind, one out on the map, a casualty, a Carrier hauling one, a member at a
station. Riders and passengers are the only roles a pass touches.

**The passes** go slowest first (`runPass`), since that member is the one holding
the party back, and every move re-reads the holds, so a wagon's tier and free
room are the load already boarded. The first move snapshots the arrangement to
`travel.lastArrangement` with the word it found; a pass that moves nobody takes
no snapshot, so a dawn that changes nothing keeps the one a Judge may still want.

| Press or moment | What it does | The pin | The word |
|---|---|---|---|
| **Fastest for all**, **Back to automatic** (`arrangeFastest`) | every member takes their pin, or the fastest they have | honoured | cleared |
| A **tile** (`setGroupMovement`) | On foot takes everyone off; Mounted, Wagon and Vessel put each member on the fastest of that kind they have, or leave them; Flying moves nobody | overridden, and kept | set |
| **Undo** (`undoArrangement`) | puts back what the last pass found | not touched | restored |
| A dawn, a join (`arrangeAtDawn`, `arrangeJoined`) | the pin or the fastest; a join moves only the one who joined | honoured | held off: nothing self-arranges under a word |
| A member's own press (`chooseConveyance`) | Automatic hands the choice back; a pick moves them and pins it | written | stands |

`selfArranging` is the gate on the last-but-one row: a journey, no word, no
fight. A dawn arranges every party that passes it, each in its own guard, and
says who moved. A dawn is a crossing of the clock, read off the step
(`dawnWithin`, `onWorldTimeAdvanced`), so nothing is stored to say it has
happened; a world with no calendar has no such crossing, and `closeDay` is its
dawn. A join is `acksExtras.memberJoined`, which `addMember` raises on the GM's
client that wrote the record, and that client answers it.

A player's press goes through the `conveyance` relay; the GM's client checks
the member is theirs and writes pin and ride together. The group's presses (a
tile, Fastest for all and Back to automatic, Undo) go through `partyPress` for a
seat that owns any member and run the Judge's own bodies.

**On the sheet** ([movement-view.mjs](../../scripts/formation/movement-view.mjs)):
the Movement section heads with the pace line, who sets the pace and on what,
how many ride, are carried and walk, and the pace, whose tooltip lists each
member's figure; a gold chip names a faster ride for the member setting it. Every
seat reads the line and the five tiles, and the tiles press on the Judge's seat
and on a seat that owns a member (`partyPress`: `movementTile`, `movementFastest`,
`movementUndo`; `canArrange` in the view). A tile
lights for the word where one stands, otherwise for how the party reads, so a
press with nothing to board still shows. The Order tab carries each member's row,
how they travel and what they may pick from, on a seat that may press for them;
a wagon that cannot roll is no pick. **Fastest for all** heads the Order tab, and
**Undo** sits beside it and in the Movement section.

**A seat that does not own a member** has no figure for them: core derives a
character's encumbrance and speed on its owner's and a GM's clients alone. Such a
seat weighs what the character bears (`borneWeight6`) and reads the same tiers
(`explorationSpeedOf`, `encumbranceOf`), so the pace, its setter and a Carrier's
figure agree across seats. It is the borne reading, without the carrying rules
core's own sum is corrected by (`docs/lib/MODEL.md`, "Capacity"), so a member
those rules lighten can read a tier slower there than on the Judge's seat. A
character's hand-set speed is on the document and needs none of this.

## The country

What the party is crossing is six keys — `ground`, `encounterTerrain`,
`territory`, the climate at `weather.climate`, `road` and `following` — and
`travelOf` ([travel.mjs](../../scripts/formation/travel.mjs)) resolves each in
one place, as the first of four sources that answers it:

1. **The Judge's word**, `travel.override.<key>`.
2. **The map**, `travel.map`: the cached reading of the hex the party token
   stands in. It is `countryAt`'s ([battlemap MODEL](../battlemap/MODEL.md),
   "Country layers") — the three painted layers, a territory a layer derives
   (the class of the domain a hex is painted into, [domains
   MODEL](../domains/MODEL.md)), the drawn roads and water lines, and the
   scene's default country — and its own `source` says, per key, whether the
   hex's paint, the deriving layer or the scene's default answered. It counts only while
   its `sceneId` is the party's scene and the party has a token; anywhere else
   the map says nothing and the next source answers.
3. **The declared record**: the six keys as the record stores them. A
   declared value equal to the module's default reads as the default: a
   stored default says nothing about what was declared.
4. **The module's default** (`COUNTRY_DEFAULTS`).

`provenance` names the answer per key — `override`, `map`, `scene` (the map's
reading, answered by the scene's default), a deriving layer's key (the map's
reading, answered by that layer: `domain` for a domain's class), `declared` or
`default` — and every consumer reads the keys it always read; none resolves a
source of its own. The map's three are its reading's `source`, passed through
as handed, so formation names no layer. While the party moves by vessel and a water line runs under it, the map's
encounter terrain is the river's table for the resolved ground
(`riverTableFor`). That is decided at resolution, so a change of movement mode
changes the table with no re-read. An overridden ground takes the table with
it: the map's and the record's tables were read with another ground, so
neither answers, and the ground's own table does wherever the table is
consulted (the encounters line, the throw); the river's table is the water's
and stands. `countryOf(formation)` returns the resolution with what the map
alone answers beside it (`mapValues`), which is what the sheet's chips
compare.

**A writer spreads `storedTravelOf`**, never `travelOf`: the record with every
other key defaulted and the six keys, `map` and `override` exactly as stored.
A patch built on the resolved view would write the map's reading back as a
declaration that outlives the paint. No declared key is migrated; a writer
carries the record's through untouched, and the pen chip's clear
(`clearDeclaredCountry`) writes the key's default over one, which is how a
declaration is retired.

**The map's reading is a cache.** `mapReadingAt(scene, point)` builds it:
`countryAt`'s six keys and their `source`, the `water` under the point, the
scene, the hex offset (`i`/`j`, null off a hex grid) and the world time it was
read at. Three writers keep it current:

- **The trace.** A drag on a journey reads the map under the token and
  `traceStep` caches the reading; the road a step walked between two hexes
  (`stepBetweenHexes`, on a scene with routes) is laid over the reading's
  `road`. A crossing whose step read nothing leaves no reading rather than
  keeping the last hex's. Off a hex grid the drag caches the reading alone.
- **The seat.** `seatJourneyHex` (a token set down rather than walked) and
  `setJourneyMode` entering a journey with a party token on the map each read
  it once.
- **The Judge's refresh.** The map changes under a party that has not moved.
  On the active GM's client (`isPrimaryGM`), a Region or a Wall created,
  updated or deleted on a scene, a change to the scene's
  `flags["acks-extras"].battlemap.country`, and a party token's arrival each
  ask `countryRefresher` for that scene. A paint layer whose values changed
  what they derive with no region written (battlemap's
  `acksExtrasPaintLayerChanged`, which names the layer alone: a domain
  reclassified, renamed or given another liege) asks for each scene a party
  token stands on that holds that layer's paint (`partyScenesPaintedWith`);
  only a reclassification reads differently. One `refreshCountryOn` per scene per
  burst, a quiet interval after the last call, re-reads the map at every
  journeying party token there and writes only a reading that changed
  (`sameReading`); the party sheets redraw when one did. A burst with no Wall
  in it keeps the cached road, route and water of a party still in the same
  hex, because the road may be the one its last step walked, which a read at
  the token cannot see.

While a lost episode is open the token stands on the hex the party believes it
is in, and the reading is that hex's; the encounter column reads the true
hex's instead (`trueTravelOf`, §Lost). A journey the Judge has paused follows
its token the same way (`seatJourneyHex` on each drag) and bills nothing.

**The cadence is the country arrived in.** `spendJourneyMiles` reads the
encounter cadence from the territory the step arrives in (the stored travel
with the step applied, at the party's true position while an episode is
open), because the throws the step owes are thrown there.

**The sheet shows readings.** The Wilderness tab's Country section holds four
cards — ground, road, following, territory — and the line naming the table the
encounters draw on (the resolved encounter terrain, else the ground's own
table; on the Judge's seat, the true hex's while an episode is open); the Sky
section carries the climate as a fifth card on a seat that owns a member, with
the selects and Roll weather (`partyForm`, `partyPress` `weatherRoll`). The
section reaches every seat, and a player's cards carry the values alone; under unknown
country it is one line on both seats (§Lost). On the Judge's seat each card names its source, by the label
`ACKS-FORMATION.country.provenance.<provenance>` (a deriving layer's key has
one there too: "The hex's domain"), and wears the chip its
provenance earns against the map's own value (`countryChip`):

| Provenance | The map under it | Chip |
|---|---|---|
| override | a different value | **Override**, with a clear (`clearOverride`) |
| override | the same value | none |
| override or declared | nothing | the pen mark, with a clear (`clearOverride` for the Judge's word, `clearDeclared` for the record's) |
| map, scene, a deriving layer or default | — | none |

A card on a layer the brush paints (ground, territory) offers **Paint this
hex** (`paintThisHex`) while the party's hex has no paint on that layer; the
climate card offers none, since the climate is the map's setting (battlemap
MODEL, "Country layers"):
the party's scene comes into view, and `openCountryBrush` arms the brush on the
card's layer with the card's value where that layer's brush lays it, the
toolbar's own path. Nothing is written until the Judge clicks the map.

**The Judge's hand**, on the Judge tab, holds one select per key
(`travel.override.<key>`), blank for no word, with what the map reads under it
written beside it and a clear where a word is held. `applyTravelForm` routes
the six keys into `travel.override` — and the same keys named at the form's
top level, outside that group — with a blank clearing the
key and an invalid value changing nothing. A held word no longer in its
vocabulary stays an option, so a submit cannot clear it unasked. A known
route is a word only the Judge gives: nothing on the map draws one.

## The plate

[plate.mjs](../../scripts/formation/plate.mjs) draws the hex a party stands
in onto a `<canvas>` inside a plate's box: the frame's plate, and on the Judge
tab the True and Believed plates and a player's preview.

`plateGeometry(scene, center, size, {points})` is pure and works in the
plate's own pixels beside the transform from the scene's:

- the cell under the point, fitted to the plate with a margin: the hex from
  the grid's own vertices; the square on a square grid; a square one scene
  unit on a side around the point on a gridless scene;
- the scene's road and water lines that cross the cell's box, clipped to it
  (`roadWallsOf`, `waterWallsOf`);
- the stock's points, each placed by a hash of its id at an angle and a
  distance inside the cell, so a point stands in the same place on every
  render and every seat;
- the party's mark at the point, and the scene rectangle the plate shows, for
  the background's crop.

`paintPlate` paints it in order:

1. the scene's own background, cropped to that rectangle;
2. the cell tinted by its painted ground's colour (`TERRAIN_COLORS`), a
   neutral where the cell is unpainted;
3. the water (a ribbon for a river, a line for a shore) and the roads in their
   surface's colour;
4. the cell's outline;
5. the points: gold dots for this formation's found ones, dashed rings for the
   Judge's unfound;
6. the mark: the party token's image (else the party's) in a ring, or the
   ring alone.

The colours are the stylesheet's `--acks-extras-plate-*` properties.
`drawPlate` is the sheet's entry. The sheet's render step (`#paintPlates`)
paints every plate canvas the render put in the page, at once and again as
each image arrives, blank until then. A background is fetched once per source
and the last twelve are kept (`IMAGES_KEPT`); a source that fails to load is
forgotten, so the next render asks for it again. The crop takes the scene's
background as filling its rectangle, which a background placed or scaled off
it is not (ROADMAP). Nothing drawn is book art: the background is the
scene's, which is the Judge's, and every colour is the module's.

The view decides what a plate shows (`plateOf`, formation-view.mjs). A plate
draws only on a journey whose hex has a token standing in it: the party token
for the hex the party believes it stands in, the shadow for the true one.
Otherwise it shows the party image, and on the Judge's frame that image opens
the picker; a drawn plate is no button. The delve and the city never draw. The
plates share one partial (`formation-plate.hbs`), told apart by `kind`
(`frame`, `true`, `believed`, `preview`); the True and Believed plates name
their kind before the hex in what a reader hears (`plate.ariaOf`), the frame
and the preview the hex alone. A blank plate, for a party shown unknown
country (§Lost), is the frame with no drawing and no label.

## Searching the wild

One throw, three quarries
([searching.mjs](../../scripts/formation/searching.mjs)). A party sweeping a
hex for a lair, a LOST party hunting the last landmark it knew, and a party out
looking for that lost party all make the same Wilderness Searching throw — the
second and third are the first with a different quarry, and the book says so
outright. That is why the landmark search is what ends a lost episode: it feeds
`reanchorEpisode`.

The rule that surprises people, and the reason the target is not a constant:
**a party that covers ground finds more.** A faster expedition sweeps a wider
path, so its target improves as its daily distance rises. The relationship is
the rule; the ladder of distances is printed and bracketed.

Two things bite. A search costs an hour, and its throws come at the cadence
read from the book (`searching.turnsPerThrow`, RR p. 274; the aerial cadence
beside it), so a day holds only as many searches as the board has spare slots —
a forced march has none. With no cadence imported a search on foot or under
canopy refuses and names it; open ground from the air needs only its own.
And **searching draws attention**: every search owes an encounter throw, which
is what makes a lost party's hunt for its landmark a genuinely dangerous act
rather than a formality.

**From the air is two corrections, not one**, which is why it is a mode.
Over open country a flier gets MORE throws in the same time; over forest,
jungle or swamp it gets the same throws at a worse target, because the canopy
is in the way. Only one of the two ever applies. Hunting one NAMED place is
harder again than noticing whatever happens to be there, and the penalties
compound.

**Splitting the party** buys throws and costs safety in exactly equal
measure: each sub-party sweeps AND draws its own encounters, with nobody to
help. Groups near enough to come to each other's aid have not really split, and
the structure refuses to pretend they have.

**Land Surveying has three outcomes, not two.** A success reveals the true
count of places worth finding in the hex. An unmodified 1 reveals a FALSE one —
the surveyor is confidently wrong and the party is handed a number they have no
reason to doubt, which is the same doctrine as the lost mechanic. Anything else
reveals nothing at all, which is "not yet enough to go on" rather than failure.
Only the natural die lies: a heavily penalised miss is silence.

[search-run.mjs](../../scripts/formation/search-run.mjs) is the impure half.
It makes the party PAY for looking: RAW gives a searching party one
wandering-monster throw per hour, which is what turns "search until you find
it" from a free action into a decision. The encounter goes through the
journey's own chain rather than a second one of ours, so a monster met while
searching is drawn from exactly the tables a monster met while marching would
be.

Whether the hex holds anything is read three ways, and the Judge chooses
which: **Something here** is `stock` (the default on a stocked hex), which
reads whether an unfound point for this formation stands in the true hex's
record, or `yes` / `no`, the Judge's own word, under which the stock is
neither read nor written. **Looking for** narrows the throw to one unfound
point — the specific-place penalty applies — or to `elsewhere`, a search for
what is not there. Both answers are kept on the record (`camp.present`,
`camp.target`) by the sheet's submit and selected from it on render, so a
choice survives the re-render its own change makes; one the hex no longer
offers — the stock of an unstocked hex, a point since found — falls back to
the default. A find with one candidate is marked found for this
formation; with several, the whispered card lists them and the Judge marks
one. Every throw that beats the target credits a search to this formation,
empty hexes included, and the credit feeds the surveyor's target. From the air
over open country the hour buys more than one attempt; aerial is read from
the movement mode, and under canopy the ground is the true hex's even while
the party is astray.

**The search is priced on the march.** The target reads the expedition's
miles a day at the march pace whatever the day board says
(`expeditionMiles`, a march-kind copy of the record through `travelReadout`
with the dark-free speed); with no expedition table imported there are no
miles to price and the search rolls nothing and posts no card.
A tracker in the order (`kw:tracking`, or the
ability by name) adds the imported Tracking bonus; when the figure is not
registered the throw still rolls and the card carries no line for the bonus.

**A survey runs two ways**: the **Survey the hex** button, and automatically
after a search hour when a surveyor is in the order, the hex is stocked and
this formation has no assessment there yet. The thrower is the first member
with the capability; a success tells the true count, a natural 1 tells a
false one — the stored dice re-rolled until they differ from the truth,
bounded, and the card asks the Judge for a figure when the dice are missing
or the tries run out — and anything else tells nothing, so the automatic
attempt may try again after the next hour. The card carries the truth beside
what was told, and its **Tell the party** button posts one public line of the
same shape either way.

An hour searched is an hour spent: `spendSearchHour` marks the first open
search slot done and advances the world clock — it is not march budget, so
`day.hours` stands — and `acksExtras.searchHourSpent` fires with the hex
context, the subject, the attempts, and whether anything was found.

`searchOutcome` keeps a miss and an empty hex apart for the Judge while giving
the party the same silence for both, because a party that searches barren
ground all week never learns that it was barren.

## A hex's stock

A hex's lairs are the map's, not a party's: they live on the scene,
`flags["acks-extras"].hexStock[<key>]`, keyed `i:j` from the grid offset on a
hex scene and `label:<folded>` from the trace's label elsewhere
(`hexStockKey`). The hex read is the TRUE one — the lost episode's marker
while an episode is open (`trueHexOf`; with none open a marker an earlier
ending left standing is passed over, as `trueTravelOf` passes it) — so a lost
party searches the ground it stands on, not the hex it believes in. What is per formation is keyed by
formation id inside the record: which points it has found, how many searches
it has to its credit, what its surveyor was told. A write replaces the key
whole (a forced replacement, never a merge) and a clear is a forced deletion,
so a restock drops the old finds and credit, which its confirm says.

Stocking is a gesture (**Stock this hex**, a dialog) that performs the
imported procedure ([hex-stock.mjs](../../scripts/formation/hex-stock.mjs)
`stockHex`, pure): the terrain row's dice are rolled, the settled share for
the territory applied (ties round down), each lair's kind substituted by the
imported bands, and each lair drawn through the encounter chain's hand-off,
so a lair that is a monster is the monster the chain would meet. A typed
count replaces the roll and keeps the dice and share for the record, so a
misread survey can still roll a false figure. A terrain whose row is null, or
a world with no `lairsPerHex` registered, returns `needsCount` and the dialog
asks; no `lairSubstitution` returns `needsSubstitution`. The record keeps the
roll, the share, the count, the draw tree of every point, and the Judge's own
`placed` points added by hand; `stockSummary` reads it back as "up to N",
because the party learns what it finds.

**The stocked day.** `stockSummary(record, {secondsPerDay})` also reads
`stockedDay`, the calendar day the record's `stockedAt` falls in
(`calendarDayOf` at the calendar's own day length, the key the journey's day
is kept under). It is null where the record carries no stamp or the clock
keeps no calendar. The Judge's Points of interest block says how long ago
that was: "Stocked today", "Stocked yesterday" or "Stocked N days ago", from
`hexStockView`'s `stockedAgo` (today's calendar day less the stocked one,
never below zero) and `stockedLine`, and nothing where there is no calendar.
It is an age and not a day number because the band's own day count is End
day's, not the calendar's, and a second number beside it would contradict it.
The day is a reading: a restock is the Judge's gesture, and nothing restocks
on the clock.

A point can be **made a place**: `placeFromPoint` reuses the
point-of-interest promotion (`placeTokenAt`, a location actor and its token at
the hex centre, hidden until someone has found it) and records the
`placeUuid`; refused while a lost episode is open, for a point already placed,
and on a label-only hex with no centre. A place made while nobody has found
its point is made closed: the actor's ownership default is None and it carries
the `hiddenPlace` flag (`promotedPlaceData`), so no player's Actors tab lists
it and its sheet, which holds the point's note, opens for none of them.
Showing any token of it opens it to the table at Owner and removes the flag
(`installHiddenPlaceReveal`, on the leading GM client); a place whose ownership
a hand changed first keeps that and only loses the flag (`revealOutcome`), and
hiding the token again closes nothing. Ownership keeps the place off a
player's screen, not off the wire ([DECISIONS](DECISIONS.md), 2026-11-25).

The survey ([hex-stock-run.mjs](../../scripts/formation/hex-stock-run.mjs)
`surveyHex`) is §Searching the wild's; its truth is the points as they stand,
not the count rolled, because the Judge adds and removes points. The GM's
Points of interest section on the Wilderness tab shows Stock or Restock always and, once
the hex is stocked, the summary, the points with Found / Make it a place /
Remove, Add a point, Clear, and Survey the hex while a surveyor is in the
order. `api.formation.hexStock` publishes the readers and writers; a
`formation.hexStock` repair check (order 30) drops the finds, credit and
assessments of formations that no longer exist. Climate
by terrain, a hex-click tool on the map and carrying the stock into a promoted
place's notes are [ROADMAP](ROADMAP.md).

## Living off the country

The day board's `forage` and `hunt` are pickable slots.
[foraging.mjs](../../scripts/formation/foraging.mjs) resolves them, and what it
produces goes into the same pool the order eats from — which is the reason the
slots are worth picking.

The three kinds are NOT one shape, and that is why this needs structure rather
than one function. **Firewood** is per forager and may be tried as often as
wanted. **Water** is a PARTY throw once a day — one roll for the whole order,
not one each — and a hex with standing water skips the throw entirely rather
than easing it; past a group's worth of mouths the order throws again for each
further group, and a success feeds only that group. **Food** is per forager,
once a day, against one target wherever you are.

Hunting is its own activity. Game is scarce where people are, so how settled
the country is moves the target — the SIGN of that is the rule, its size is
printed. A pack of dogs each throw and each help the others to a cap, which is
what makes a pack worth keeping and what stops a kennel being an autowin.

Grazing carries three facts: it normally costs an animal its whole day, some
kinds graze on their spare hours alone and so can still travel, and barren
country feeds only what already lives there.

## Working the country

[forage-run.mjs](../../scripts/formation/forage-run.mjs) is the impure half of
foraging: it rolls what the day board set aside and DEPOSITS what is found.
Water is thrown for the party once; food and firewood are each forager's own
attempt; hunting is its own throw again. Standing water is taken freely with
no throw at all, and `standingWaterOf` says when there is some: the camp's
*Water at hand* declaration, a river the party is following, or a river table
as the encounter terrain — both as the country resolves them (§The country),
so a navigable water line under the token is standing water. The sky's
firewood and water penalties (§The
weather, *what the sky does beyond speed*) ride each target as a `weather`
part, and a party *Willing to steal* pays no settled-country part at all: the
crop is somebody's, and the penalty is for holding back. Work the country
works only the hunt and forage slots not yet done, marks them done and runs
the clock by their hours (`spendActivityHours`, the same spend a search hour
makes); a day whose slots are all spent says so instead of rolling twice. The
press is `workTheCountry` ([party-press.mjs](../../scripts/formation/party-press.mjs)),
which answers `noHours` for a day that set none aside and `worked` for one
whose hours are spent, for the pressing seat to say, on the Judge's seat and a
member-owner's alike.

What is found goes into the FORAGER's own pack, flagged, never into a separate
party store: the pool is already the sum of what the members carry, and a
second store would be a second answer to the same question.

## The camp panel

One section on the Wilderness tab, Camp, rather than three, because a Judge weighs
these together: how long the packs last, who is going short, and whether
tonight's chosen hours are worth spending. Three panels would hide the trade
between them, and the trade is what the day board exists to make visible.

It shows the supply forecast in days for the whole order, then the **vessels**
and a **Going without** table, and, Judge-side, what each picked slot is
actually worth tonight: the forage targets for food, water and firewood, the
hunting target moved by territory, and the search target with how many hours
the board is holding for it. Anything unimported leaves its figure blank rather
than showing a number.

- **The two figures carry their parts.** The Food and Water days each have a
  `data-tooltip-text` built at render (`provisionTip`): the figure, the
  person-days the packs pool and the mouths, then a line per item carried,
  `<member>: <item> ×<units>` with its size and where the size was read (the
  item sheet's own source words, `provisionOf`'s `sizeSource`) and, for a
  vessel, what is left, and for found water its count and the days it holds; an
  item with no size is a line with the page reference and no figure. Food counts hunted game as `foodDaysOf` does, so the lines add
  up to the figure. Water adds the need per person where today's weather raises
  it. The class `acks-extras-camp-tip` lets the tooltip keep its line breaks.
- **Vessels** (`camp.vessels`, `camp.canRefill`): a row per water vessel a member
  carries, `<member> · <item> ×<units>` against what is left of its full
  complement, `empty` at nothing and the page reference where it has no size.
  Found water (§Spending, "Found water") is no vessel and has no row; it stays
  in the Water figure and its tooltip, named there as found water with its
  count and the days it holds.
  The Refill press (`refillVessels` in `SHARED_ACTIONS`) is drawn where the
  seat owns a member and fills the vessels of the members whose actor it owns
  (`actor.isOwner`; a Judge owns every actor, so no Judge-only gate stands); one
  notice counts what was filled and names the unsized vessels left as they were.
- **Going without** (`camp.members`): every member is a row, with the hunger
  and thirst rung. A seat that owns the member (`editable`: the actor's
  `isOwner` on this seat) gets a select for each ladder, its rungs the
  `NOURISHMENT` and `HYDRATION` ladders in `lib/survival.mjs`; any other seat
  reads the word. A rung set by hand carries a "set by hand" mark. Exposure
  and the Constitution lost ride at the end of the row.

**A rung set by hand** belongs to the actor, so it is routed round the
formation record: each select is a staging pick (`data-pick`, no `name`) with
`data-rung-for` and `data-ladder`, bound by `bindCampRungs`, whose `change`
writes the actor's `survival` flag through `setBodyRung` as the seat, after
checking the actor is a member's and is owned. The write is `setRung`: the rung
chosen, that ladder's two runs reset, and `handSet[ladder]` true. Neither
rung steps down on a day short of full, so a hand-set higher rung stays until
the body gets a full day's ration or water. The mark lives
in the flag as `handSet: {nourishment, hydration}`, both keys always written
(a stored flag merges objects, so a missing key would keep a stale `true`).
`survivalOf` carries it, and `advanceSurvival` clears the mark of each ladder
the day steps; a ladder passed as `HELD` is not stepped, so it keeps its mark.

A seat that owns a member also carries the camp's exposure (hours, at a heat
source, wet) and the three declarations, each a plain yes or no on the travel
record (`travel.camp`): *Willing to steal*, *Water at hand* and *Sleeping in
armour*; they write through `partyForm`. The worth of each slot above stays
the Judge's. The Day section before it, drawn to the same seats, takes the day's own two: the
count of traps managed and a night without sleep (`travel.day.traps`,
`travel.day.noSleep`), which end with the day and ride its log row, because
End day resets the board before the throws they owe are rolled. Each section
submits under a hidden `declared` marker, so an unticked box is written as no
rather than left as it was.

## Provisions

The group half of survival: `lib/survival.mjs` knows what going without does to
one body, and [provisions.mjs](../../scripts/formation/provisions.mjs) knows
what it does to a party.

The rule the file exists for is that **a party shares.** Rations sit in
whichever packs happen to hold them, and a marching order does not let one
character starve beside another's full sack — so supply is pooled across the
order and dealt out, and only a pool that cannot cover everyone puts anybody
short. Food and water are dealt independently, because well fed and parched is
a real day and in a desert it is the usual one.

**One supply reader, `provisionOf`.** It answers what ONE item is as a
provision, null or `{kind, units, perUnit, days, source, sized, sizeSource,
left}` (kind `food`, `water` or `hunt`; `units` the stack count; `perUnit` the
days a unit holds; `days` what the item still holds; `source` how the KIND was
read; `sizeSource` how the SIZE was; `left` a water item's days now). `daysCarried`
sums it over an actor's items by kind, and the camp's forecast, the day's meal
(`runProvisionDay`) and the Supplies press (`consumeRations`) all ask it, so
no two of them can disagree about what is carried.

The KIND is the first step that answers:

1. **Declared.** `flags["acks-extras"].provision = {kind, perUnit, left}` is a
   Judge's word, honoured on a good of any type, since the item sheet offers
   the Provision fieldset wherever a declaration stands. `kind: "none"`
   declares the item no provision and nothing below is asked; an unknown kind
   is ignored.
2. **Foraged.** The flag foraging writes on what it deposits (`food`, `water`
   or `hunt`).
3. **Imported.** The importer's identity on the item: `cookbook.id` on an
   entry made from its described row, `skin.base` on a class-kit item cut from
   one. The two food entries read as food and the vessel entry as water, except
   that a vessel whose own name says wine and not water holds none.
4. **Name.** A hand-made item with no identity, by WHOLE WORD only: the word
   ration, or a waterskin or canteen. A fragment of another word (the
   letters of "Regeneration", "Restoration") and a word that only sounds
   wet ("holy water", "Water Walking", "Eelskin") read as nothing.

Steps 2 to 4 read goods of type `item` alone, the type whose sheet offers the
Provision fieldset without a declaration (containers are of that type), so a
weapon or armour named like a ration, or carrying the foraged flag or an
import stamp, reads as no provision until a Judge declares it one. Every item
the reader can read is therefore one whose sheet shows the fieldset
(`provisionView`'s `offered`).

The SIZE, the days one unit holds, is read apart from the kind, from the first
step that answers, whatever gave the kind:

1. **Declared.** `provision.perUnit`, a positive number. A hand size on an item
   read as it reads brings it into the count.
2. **Foraged.** One day a unit: foraging counts in person-days.
3. **The page.** `cookbook.read` on the imported item: a ration's `days`, the
   duration its price row's label states (`gear-prices.mjs` `labelDays`), or for
   a vessel one share of the vessels the paragraph counts to a person's day
   (`perDay`), else `holds.amount / daily`, what it holds as a fraction of that
   day, all read from the vessel entry's own paragraph in one unit
   (`vesselFigures`). The count wins where both are read: it is the page's own
   rounding of the two figures. A class-kit copy sheds the importer's stamp and carries
   the same keys under `skin.read`.
4. **The name.** A duration in the item's own name: an optional whole count and
   a whole word week or day, a week being seven days.

Where none answers the item is **unsized**: `perUnit` and `days` are null,
`sized` is false, and no stand-in figure is written. `daysCarried` leaves it
out, `unsizedProvisions(actor, kind)` lists it (`[{item, kind}]`) so a surface
can name it, and the Supplies press never spends it. The ruling is in
[DECISIONS](DECISIONS.md), and the item sheet's Provision fields set a size by
hand (docs/equipment/MODEL.md, "Provision fields").

A water item is kept as what is left (`provision.left`, days across the whole
stack): clamped to what the stack holds, full where never set, and a null or
blank `left` is never set. `days` for water is that figure. A food unit part
eaten holds fewer days: `spendFood` keeps the days eaten in the `uses` flag and
`provisionOf` takes them off the first unit, so a week's ration with three used
holds four days of it. A `uses` inside the unit is kept as written, so a half
portion may leave a unit holding less than a day; one at or past the unit's
size is stale and leaves the unit's last day.

Pooled figures are compared with `EPSILON` (1e-9) wherever they meet a need or
are floored (`dealProvisions`, `provisionForecast`, `daysCarried`), so five
fifths of a day read as a whole day. Every surface that warns of short food or
water (the Camp section's `short`, the strip's supplies line) reads the
forecast, which reads `foodDaysOf` and `waterDaysOf`, which read the items'
`days`: a vessel's `left`.

HOW a shortfall is spread is a Judge's call, not the book's — it prices what
hunger does to a body, never who a captain chooses to feed — so both honest
policies ship behind a setting. `even` puts the whole order on the same reduced
ration; `triage` feeds as many as can be fed properly and leaves the rest
empty. They spend the same supply and differ only in who suffers. The default
is `even`.

`even` is deliberately coarse: a pool that cannot manage even half a ration
each feeds nobody rather than pretending a sip is a meal, and does not spend
itself on the fiction. That coarseness is the ladder's — it knows three levels
and no more.

### Spending

[provision-spend.mjs](../../scripts/formation/provision-spend.mjs) is the one
consumer of what a pack holds, so the Supplies press and End day cannot spend
the same day twice.

- **`spendFood(actor, days, {kinds})`** takes `days` (fractional where a half
  portion is dealt) from the actor's SIZED food, the unit worth the fewest days
  first, so a day's ration goes before a week's. A unit part eaten keeps `uses`
  in days; the stack's quantity drops when a unit is used up, and an emptied
  stack stays in the pack. An unsized item is never touched. It returns what it
  spent, what it could not give, and the items drawn on. `kinds` is `food` for
  the press; End day adds `hunt`, which its pool counts.
- **`spendWater(actor, days)`** draws from the vessels' `provision.left`, never
  below empty. A vessel emptied stays in the pack, its quantity unchanged; the
  write merges into the item's own `provision` flag, so a declared kind or size
  is kept. `left` is across the whole stack. Found water is the exception
  (§Found water below): it leaves as units.
- **`spendShares(actors, shares, spend)`** draws each member's share from their
  own pack first and what is left owing from the rest of the order's, in member
  order.
- **The press** (`consumeRations`) spends a day a member through `spendFood`
  and reports who ate what and who is out. A member it spent anything for, a
  whole day or part, is marked `flags["acks-extras"].fedOn` as
  `{formation, day, days}`: the formation's id, its End-day counter
  (`fedDayOf`: `travel.dayCount`, which only `endDay` advances) and the days
  given, up to one. A member it gave nothing keeps the mark they had. A press
  again on the same day for the same formation asks only for what the mark
  says is owed (`1 - days`) and adds what it spent; a member marked a whole
  day is skipped and listed as already fed.
- **End day** (`runProvisionDay`) deals the pooled food and water and spends
  what it dealt through `spendShares`. It reads the mark through `fedPartOf`,
  which counts a mark only where its formation and day match the formation
  being closed, and reads a bare number, the shape an earlier release wrote,
  as a whole day for that counter in any formation. A member given a whole day
  is counted fed in full, dealt none and spent nothing for. A member given part
  of a day is dealt as any mouth, spent for no more than the rest of the day,
  and takes the level the press's part plus that spend reach (placed by
  `dealProvisions` on one mouth), so the day's food is the part plus the spend
  and never more than one day; the food spent is then less than the supply
  less what remained by what the cap held back. End day advances the counter,
  so the mark is stale on the next day and is never cleared. The counter is the
  End-day count alone, so a clock moved ahead with no End day leaves a mark
  matching, which errs toward not charging. The result carries `spent: {food, water}` and, per
  member, what was drawn and from whose pack.
- **A held ladder.** A member dealt less than full of a kind while carrying an
  unsized item of that kind (`unsizedProvisions`) has that ladder passed to
  `advanceSurvival` as `HELD`: the runs and the rung do not move, and the
  ladder charges and recovers nothing. `HELD` is no member of `RATION_LEVELS`.
  The toll card names each such member, the items (`name ×count`) and the
  page reference, and a size set on the item brings the member back into the
  next day's count. A held ladder is not stepped, so a rung set by hand on it
  keeps its mark (§The camp panel).
- **Refill** (`refillVessels(formation, {only})`, `provision-day.mjs`) sets
  every sized vessel of each member `only` accepts to full by unsetting its
  `left`, which reads as full and follows the stack's size. It returns
  `{filled, skipped}` as `{actor, item}` rows, `skipped` being the unsized
  vessels. It carries no Judge-only gate: who may press it is the caller's
  `only`, by Foundry ownership of the actor holding the vessel. The Camp
  section's Refill press calls it (§The camp panel), as does nothing else.
- **Found water.** A forage deposit of water (`isFoundWater`: the item reads as
  water and carries the `foraged: "water"` flag) is water already found and no
  container. Its quantity counts the days found, a day a unit. `spendWater`
  draws it down as `spendFood` does a ration: the quantity drops to the units
  still holding a day, so five found days drawn to one leave a stack of one and
  no `left`. A part-day is held as `provision.left` over the last unit, the
  quantity kept at its ceiling, and a whole count unsets it again; Left is
  drawn on the item sheet for a found stack only while one stands. A deposit
  that lands on a stack carrying a `left` raises it by the days found as well
  as the quantity (`forage-run.mjs` `deposit`). `refillActor` passes found
  water over and its notice counts vessels only, so a Refill never gives back
  days that End day drew.

The rulings behind these are in [DECISIONS](DECISIONS.md), 2026-11-27.

## The weather's toll

After each body's meal and exposure walk, `runProvisionDay` applies what the
sky does to the body beyond its meals, from the merged effects of the day's
conditions (§The weather): the sun's burn to a body without protective
clothing that worked outdoors the imported hours, written through the
hit-point tool; the heat's armour save, one throw per hour of exposure for a
body wearing the imported stone or more, a failed hour adding a `fatigued`
stack; the frostbite save of a body the cold left hypothermic, a failure
marking it `frostbitten` with the die and the row the Judge resolves from the
book; and the week's disease, whose run of consecutive days under each sky is
the PARTY's and lives on the formation (`travel.weatherRuns`, advanced once a
day and dropped by a day the sky changes), a run that reaches its count
throwing once per body and marking `diseased`. Every outcome lands on one
whispered card, posted only on a day that has one; a sheet that states no
death target makes no save, and an unimported figure fires nothing.

**Shelter.** Whether a body has clothing for the cold is `sheltered(actor)`
([provision-day.mjs](../../scripts/formation/provision-day.mjs)), read by End
day and by the night's rest alike. It takes each carried item of type `item`
or `armor` through `shelterOf`
([shelter.mjs](../../scripts/formation/shelter.mjs)): the flag
`flags["acks-extras"].shelter` first (true counts, false never counts), and
where it is unset a whole word of the item's name from the list in the same
file, a plural allowed, so `Furs` and `Fur-lined cloak` read as shelter and
`Furnace` does not. A weapon is never read. The item sheet's Weather control
sets the flag and its note prints `shelterOf`'s answer (docs/equipment/MODEL.md,
"Weather fields").

## The night

`closeDay` captures the closing day's sky, ground, exposure and declarations
BEFORE `endDay` advances them, and once the day's entry and its encounter
throws are written walks every member through the night
([rest.mjs](../../scripts/formation/rest.mjs)). Whether the night was restful
is `lib/fatigue.mjs`'s answer (`restfulNight`): not when the Judge declared no
sleep, not when the sky asks for a heat source, clothing or both and the body
had less, and not when a sleeper in armour fails the throw against the stone
it bears. The body's fatigue ladder then steps once (`fatigueStep`; the clocks
are `docs/lib/MODEL.md`, Survival) and its `fatigued` stacks are written
through `setConditionStacks`, so the condition's own math applies them. One
whispered card says each body's night: the armour throw, why a night was not
restful, why the stacks moved, and how many rounds an armoured sleeper needs
to don the kit. A night nobody has priced tires no one and the card carries no
line for it.

## Flight

The expedition above the ground rather than on it
([flight.mjs](../../scripts/formation/flight.mjs)), deliberately smaller than
either the march or a voyage: a factor on top of the land derivation, with none
of the navigation, footing or road machinery, because a flier meets none of it.

A full day aloft collapses to the imported factor; a partial day BLENDS, so the
grounded hours keep their own speed and only the airborne share is multiplied.
Wind is the one weather that bites flight specifically; a storm bites it
through the air-speed factor its effects entry states, which supplants the
ground's storm condition the way the wind's factor supplants its own. A flying mount is
priced by a threshold rather than a slope — full to its normal load, slower
beyond it, and grounded past its maximum, which needs no table to be true.

The ground below still counts — RR prints the terrain multipliers under Flight
Speed — and which factors a flier meets is the `flying` mode's business
(`docs/lib/MODEL.md`, Movement modes), not this file's. Flight contributes only
what flight itself is worth, and marks its wind as superseding the ground's.

## Stored exploration

A scene's explored ground is stored per seat as FogExploration documents, and
a client loads its own seat's NEWEST document by timestamp. A client holds
only what it loaded or created; the Judge's client never holds a player's. So
every write the module makes to other seats' fog — anchoring a map, and a lost
episode's faked reveal, revert and credit — reads the documents from the server
(`exploredDocs` in [map-items.mjs](../../scripts/formation/map-items.mjs)),
writes onto each seat's newest (`writeExplored`), and creates one only for a
seat that has none. A seat told to reload fog first points its cached copy at
the server's newest, because core loads a cached copy in preference to asking.

An older copy is never shown and never deleted by these writes.

## Lost

A lost party is somewhere real and believes it is somewhere else, and the
feature keeps both. Four files, each ignorant of the others, and one that knows
the order they move in:

- **[lost.mjs](../../scripts/formation/lost.mjs)** — the ledger. The anchor
  (the last known landmark), the believed hex, the faked ground, and the
  OBSERVATIONS: pairs of where a thing was really seen and where the party
  thinks it saw it. Pure, so the transitions are testable.
- **[shadow.mjs](../../scripts/formation/shadow.mjs)** — the true position, as
  a hidden, sightless token flagged to its formation. A token rather than a
  coordinate because every question worth asking about a lost party is a
  distance, and Foundry already answers distance questions about tokens.
- **[lost-fog.mjs](../../scripts/formation/lost-fog.mjs)** — the faked reveal
  and its undoing. Uncovers the GROUND for the players and nothing else; the
  Judge's own fog is never touched. The snapshot is taken once before the first
  fake and written back whole, because subtracting from a live bitmap drifts.
- **[lost-episode.mjs](../../scripts/formation/lost-episode.mjs)** — the only
  caller that knows the ORDER: snapshot before the first fake, and faked ground
  closed before anything is credited.

An episode opens on the party's own scene, and only while the Judge is viewing
it, because the faked reveal can only be drawn where it is seen. A failed
navigation throw opens one at once (§The navigation throw), with the truth and
the belief in the hex the party token stands in, and the card's **Begin**
opens the same way once the Judge views the scene (`beginFromCard`, nothing
asked); **They strayed…** on the Judge tab stays the Judge's own opening,
which takes the face the party wandered toward or rolls it. The ledger
records that scene and its level. From then on every fog write — the revert,
the credit — goes to that scene and level, wherever the Judge happens to be
looking. A Judge who re-anchors from another scene is told to open the
episode's scene when there is ground to credit, and nothing is written.

The snapshot is read from the server (see *Stored exploration*).

The ledger's `phase` is `astray` (the party does not know), then `aware` (it
knows, and still does not know where), then closed. `active` is kept on the
record as `phase === "astray"` for the readers of the raw travel record: the day
log's lost mark.

Three endings, and only one of them gives anything back. **Discovery** (*They
realise they are lost*, the Judge's press, which the day's throw offers when
it succeeds while the party is astray) turns the episode aware and tells the
party it is lost, nothing more. The faked ground closes, the observations go with it, and the
shadow stays exactly where it is, because the party is still standing there and
still does not know where that is. **Re-anchor** (it finds its last known
landmark) is the only transition that credits. The false ground closes first,
then every observation is re-placed at the hex it was really made in. The Judge
may step the party token onto its shadow, and every shadow retires. The step is
a truth move, which the movement hook skips, so it seats the journey hex and the
map's reading of it itself (`seatJourneyHex`, §The country). An aware
party has nothing left to credit. **Retreat** (*They turn back*) keeps neither:
the false ground closes, nothing is credited, the party token stays where it
stands, and the shadows retire.

Shadows are cleared from EVERY scene on each ending and when a formation is
dissolved. A shadow is a token of the party actor, so the party-token adoption
hook skips it. At `ready`, the primary GM deletes shadows whose formation no
longer exists. A shadow whose formation exists with no episode open is a discovery's
leftover. The Judge tab's episode section says so and offers the same two
closing buttons, which move the party onto it or remove it. The repair tool's
`formation.shadows` check lists every such marker across the world, with the
spares and the members whose actor is gone (`formation.members`)
(docs/lib/MODEL.md, "The repair tool").

**The party token is the belief; the shadow is the truth.** Every seat's
plate, Country cards, strip and band read the party token's hex, which is
where the party believes it stands. What happens to the party happens where it
is: while an episode is open, in either phase, and its shadow stands on the
episode's scene, `trueTravelOf` ([travel.mjs](../../scripts/formation/travel.mjs))
resolves the country over the map's reading at the shadow — its hex, its
country, its water — through the Judge's override and the grounded rule
exactly as at the token, and the encounter column reads it: the cadence
(`spendJourneyMiles`), `hexContext` and the hook it feeds, the hex throw and
End day's throws (`rollDayEncounters`). The sky reads it too: the day change
(`settleDayChange`) and Roll the sky (`rollWeatherNow`) take the climate, the
season and the ground's mud-proneness from the true hex, so a Country card
showing the believed climate can sit beside a sky rolled for the true one. With
no episode open, or no shadow, it is `travelOf` itself. The stock and the search read the true hex through
`trueHexOf` (§A hex's stock).

**The drag walks the truth.** On the active GM's client, while an episode is
open and its shadow stands on the hex scene the party token walked, a drag
moves the shadow by the token's own displacement, one step per hex the drag
entered, before the spend, so the throws the drag owes read the true hex.
`astrayPath` (pure) takes the grid's direct path between the token's centres
before and after the drag and moves the truth from the shadow's centre by each
hex's displacement from the first, which is the token's displacement snapped
to the grid; `walkTheTruth` hands the pairs to `walkAstrayPath`, which walks
them in order and paints the faked reveal once, after the last, so a drag
across several hexes writes the players' fog once. A drag inside one hex walks
nothing. The hook's work is queued per formation (`onPartyTokenMoved`): two
updates of the party token that resolve together are walked one after the
other, the second from where the first left the shadow.

**Shift the truth** (the Judge tab, `shiftTruth` with `data-direction`) moves
the shadow one hex toward one of the six directions, or a blind face off its
hex (`roll`, the pad's centre cell), and records the pair through `walkAstray`
with the belief unchanged. It needs an open episode and a shadow on a hex
scene; an astray party with no hex of its own recorded moves nothing, since
the ledger would key a hex it cannot name.

**Where they are**, on the Judge tab, shows two plates (§The plate): True, the
shadow's hex (`truePositionToken`), and Believed, the party token's. While
they differ the believed plate is dashed and gold, and a compass badge names
the hex direction from the belief to the truth (`compassBetween`, one of six
names from the grid's own centres, no distance). With no episode open both
read the party token: a shadow an earlier ending left standing is not where
the party is.

**What the party is shown** is the Judge's choice, `travel.shown`: `believed`
(the default) or `unknown` (`SHOWN_KINDS`), set by the two tiles on the Judge
tab and written by `applyTravelForm`. Under `unknown` a player's seat gets a
blank plate (the frame, no drawing, no label), no hex on the band, the strip
or the day log's rows, no count of miles to the next throw on the strip, no
territory or following chip, and one "Unknown country" line where the Country
cards stood. The Judge's own frame and Wilderness tab show the same under a
gold overline, "Shown as unknown country", with the strip's count kept, and
the hex field keeps the record's label. The encounter column is untouched. The section
previews a player's seat through `buildTravelView`'s own `asPlayer` branch:
one view, one template.

## The navigation throw

**Once a calendar day, at the day's first step off a road.** `navigationOwed`
says where today stands: `owed`; `thrown`; `following`, where a road or a
route the party follows spares it (`landNavigationSpec`'s `throws` false); or
`none` off a journey. The day is `journeyDayKey`, `"<calendar day>:<End-day
count>"`: the calendar day the world clock stands in (`calendarDay`, empty on
a clock that keeps none) joined to the End-day counter, so a new day begins
when either moves: End day on a clock the module does not advance, or a march
that runs past midnight with the day open. The key is read before the step's
spend, so a step that spends into the next calendar day throws for the day it
began in. A journey drag that spent miles, on the active GM's client, and
**Next hex**, on the pressing Judge's, call `throwDayNavigation`
([journey.mjs](../../scripts/formation/journey.mjs)) after the spend: when the
throw is owed, the day is claimed inside the ledger's lock
(`claimNavigationDay`), so a second step the same day finds it made, and the
throw is rolled, recorded and whispered (`postNavigationThrow`). The lock is
a client's: two GM clients stepping one party in a day can each throw
(ROADMAP). The ground and the route are read at the hex the party believes it
stands in. End day throws nothing.

**The record** is `travel.navigation`: `thrownOn`, the day key of the last
throw; `lastResult`, that throw; and `history`, the last `NAVIGATION_HISTORY`
(ten), newest first, each `{day, count, hexLabel, target, total, natural,
success, by}`. `count` is the End-day counter the throw fell in, which the
Judge tab's row shows as the band's day number (`count + 1`); an entry
without one shows a dash. `by` is `step` for the
day's first step and `judge` for the Judge's
press (`NAVIGATION_BY`); `success` is null for a throw that could not be made,
its target unimported. `navigationOf` normalizes it, `withNavigationThrow` is
the pure append and `recordNavigationThrow` the writer.

**The card** is whispered to the Judges
([navigation-card.mjs](../../scripts/formation/navigation-card.mjs)). A
failure with no episode open opens one at once where the party token stands
(`beginEpisode`); where that is refused, because the Judge is not viewing the
party's scene, the card says so and offers **Begin**, which opens it the same
way once the scene is viewed (`beginFromCard`), no face asked, since the
party has walked nowhere yet but where it stands; a party whose hex is
untraced is told so, and Begin waits for one. While an episode is open the
throw is still made and opens
or closes nothing: a success while astray offers **They realise they are
lost** (`discoverEpisode`), because the success tells the party THAT it
strayed, not where it is. A press on a card whose moment has passed does
nothing.

**Navigation, quietly**, on the Judge tab, says when the next throw is owed
and lists the history, each row's day the band's own number. **Throw now**
(`navigationThrowNow`) throws by hand and counts as the day's throw (`by:
"judge"`); a party a road or a route spares owes none, and the Judge is told
so.

**Following spares the throw.** RAW spares a party that keeps to a navigable
river, a road or a route it knows from the lost throw (RR ch. 6). A road
answers through `road`, and `following` carries the other two. A navigable
water line under the token reads as `river` by itself (§The country);
`knownRoute` is deliberately vague because the book is, and what counts as a
route the party knows is the Judge's call, given in the Judge's hand.

The throw itself is `rollLandNavigation` — a d20 against the terrain's imported
target plus the marching order's competence, with an unmodified 1 failing
whatever the bonus.

The competence is `navigationCompetence`: a member holding the Navigation
proficiency or the Pathfinding power earns the `travel` document's
`navigationBonus.either`, the two held between them earn its `both`, and a
figure not imported counts for nothing and the card carries no line for it.
A throw whose terrain target is not imported is recorded and posts no card. The travel import writes the row from one sentence on RR p. 275, the
first signed figure for either and the second for both.

## The city

A third mode beside delve and journey. A settlement is crossed in **blocks and
turns** — too short for the expedition scale, too long for the dungeon turn —
and the shape is the journey in miniature
([settlement.mjs](../../scripts/formation/settlement.mjs)): a **pace** decides
how far a turn carries you, a **navigation throw** decides whether you arrive
where you meant to, and **where you are standing** decides how often the street
answers.

Three structural facts carry it. Only a commuting pace can lose its way — a
meandering one is already reading the street signs. A route walked before needs
no throw at all, while a destination reached before by another way is easier
but not free. And a large party straggles through a crowd in tiers, which bite
the commuting pace alone. That those tiers EXIST is the rule; where each starts
and what it costs is printed, so the ladder is registered — the `cityTravel`
doc (`paces`, `navigation`, `straggling`, `encounters`), deliberately not
`settlement`, which henchmen already owns for market class by families.
Nothing here ships a distance: an unimported city leaves its figure blank
rather than moving the party an invented number of blocks, and a
figure that never arrived is never shown as a zero — a known destination with
no imported modifier throws bare and the panel adds no line for it.

The settlement document expects `gateTolls` and `smuggling` tables — what a
pass through the city's gates costs its merchandise, and what the syndicate
charges to move goods past them. Both are printed and arrive through import.
`gateTolls` is charged by the markets feature's gate at a market set to its
city's own toll (`docs/markets/MODEL.md`, "The city's own toll"); `smuggling`
waits on the consignment service (`docs/factions/ROADMAP.md`).

**A city turn is marked off the same way a dungeon turn is: the party walks
it.** A journey is timed by the world clock its miles run (§The journey), not
by the turn tracker; a settlement is timed in the same turns a delve is, so
the movement seam's dispatcher hands it to the turn engine's
`onPartyTokenMoved` and there is no button to press.
One tracker serves both, and only the distance a turn buys differs —
`turnDistance` asks the mode: a delve spends an exploration move, a city spends
the pace's blocks at the width the SCENE draws them (`feetPerTurn`, taking
`blockFeet` from the battlemap setup record). How wide a block is belongs to
the map rather than to the book, which is why it is declared in Scene
Configuration and not imported. **The Judge types that width in the scene's own
units and the comparison is made in feet**, so it is converted where it enters
the tracker rather than where it is stored: the stored figure is what the panel
prints back beside those same units, and converting at the store would show a
thirty-metre block as ninety-eight. A city map that has not said falls back to the
party's walking speed and the panel states which of the two is in force — a
party that moves and is told nothing happened reads as a broken module.

**A board is counted in one city, and a city may span maps.** The settlement
board carries the stamp of the city its blocks, turns, stay and hunt were
counted in (`travel.settlement.sceneId`, a scene id). An arrival on a
settlement scene whose city is not the stamp's re-enters: the tallies, the
stay's stamp and the hunt go, and what the Judge set stays
(`reenterSettlement`). A scene's city is `cityStampOf`'s. From the place the
scene draws (location's scene link) up the places' parents, it is the map of
the outermost place that has one calling for a settlement: the place's
verified mirror, else the lowest-id scene linked to it. So a city's streets and
the map of each building inside it are one city, and stepping indoors keeps the
tally. A scene no place links is its own city, and so is every scene while the
location feature is not loaded. The board's writer stamps whatever scene it is
handed as that scene's city (`enteredSettlement`), and an unstamped board is
foreign to the first named city it reaches (`boardIsElsewhere`). A dungeon map inside a city is another mode, so
coming back out of it is an entry and starts a fresh tally.

Because it is the same tracker, a city turn costs what a dungeon turn costs:
the torch burns down, the spell runs out, the rest interval accrues, the world
clock advances. The delve's action surface comes with it — listening, a hasty
or methodical search, doors and their spikes, traps — because none of those
ever consulted the mode or the clock: they call `advanceTurns` directly in
every mode. `clock.paused` gates exactly one thing, the turn engine's
`onPartyTokenMoved`: the Judge's Pause button stops the party's own WALKING
from spending turns. On a journey the same button, recorded as
`clock.pausedBy === "judge"`, stops a drag from spending miles; a mode change
clears the pause and re-anchors the baseline.

**What the city keeps for itself** is the encounter cadence and the way. The
street is not the dungeon's every-N-turns throw at a different number: how often
it comes round is decided by where the party is standing and whether it is dark,
and the same turn owes a navigation throw the dungeon never asks for. So
`onTurnCompleted` hands a settlement turn to `cityTurnCompleted` and returns
rather than falling through to the wandering-monster throw as well.

The two throws a city turn can owe are made on **different dice**: the way is
found on the game's own throw, `NAVIGATION_DIE` (`settlement.mjs`), against a
target on that scale, and the street answers on the die the `cityTravel`
document's `dice` table carries (`streetDie()`, JJ p. 80), against a cadence
target priced on that die's scale. The same table's `incident` die (JJ p. 81,
`incidentDie()`) is the one the city's own incident list is thrown on where
neither a drawn RollTable's formula nor the list names one. Both are rebuilt
from their integers before a roll. With the street's die not imported nothing
is thrown for the street and neither the turn nor the stay reports a quiet
street. The card names the die it
rolled, because a throw whose scale is wrong changes how often the street
answers while changing nothing a Judge can see.

**What a Judge draws over the street wins.** `resolveCityCadence` puts the
layers in order — street, then an Encounter Zone, then a district, each
overriding the one before it — and **per field**, so an override that states
only an interval keeps the target beneath it and a Judge never restates what
they did not mean to change. The order is by KIND and not by what is drawn
inside what: a district is a quarter's gazetteer entry and outranks a zone
drawn within it, which is also the order `pickIncidentSource` takes a table
in — the two would be incoherent read any other way.
A zero in an override's box means *inherit*, which is what the behaviour
schemas initialise to. The intent modifier is the party's rather than the
place's, so it is re-derived from whichever layer's bare target answered and
can never be taken off twice. `pickIncidentSource` settles the other half
separately, because whether something finds the party and what it turns out to
be are different questions a Judge answers in different places: a district's
wanted table, then its ordinary one, then a zone's, then the city list the MAP
names, then the world's own.

An override's table is **drawn with its own formula**, the way the delve clock
already draws a zone's. The two city lists are **read by band** instead,
because each carries a shift after dark that reaches rows past the die's last
face, where a draw can never land: the world's imported list is a d100 with the
registry's shift, its rows coming from the imported RollTable
`jj.settlementEncounters` alone (`settlementEncounter` reads only the rows it is
handed and answers null with none), and the map's list (`sceneIncidents`, the battlemap setup
record) is thrown on its own formula with the shift the map states. One pure
reader serves both (`readIncident`); the shift and the band are handed in,
because they belong to whichever list is being read.

**A city list can hand its roll to the quarter.** The map states a band of its
own list, and a total inside it is answered by the `specialTableUuid` of the
district the party stands in — read the same way (`throwBanded`): thrown on
its own formula, with the district's `specialAfterDark` added once it is
dark, so its rows past the die are reached exactly as the city's are — and
reported with the city throw that sent it there (`via`) so the card shows
both dice. The band is asked of the TOTAL, so the dark can carry a roll into
it or out the far side. A band with nothing to hand to — no district, none
with a special list, a list that is gone or has no ranged rows — leaves the
city row's own words standing and the card says the special list could not
be read. A district's special list is not its `tableUuid`: that one REPLACES
the city's list for the whole quarter and is picked ahead of it, so a quarter
that sets both never sees its band. `specialAfterDark` is blank until stated
— the importer's map step writes it from the list's own shape, as it writes
the map's — and a blank is read as none.

**The board says which list answers.** `incidentRouting` walks
`pickIncidentSource`'s order the way the turn will and names the first list
that exists, what it adds after dark, and the band it hands to the quarter's
list; the panel prints those lines to the Judge (`listLines`), and a list
named ahead of the answer that no longer exists is printed as a warning
there and on the turn card (`passed`), because a rebuilt roll-table shelf
leaves a map naming lists that are gone and the walk would otherwise fall to
the world's generic list in silence. The importer's map step repairs those
links on a held map (`docs/importer/MODEL.md`, "Maps"). The card's own
incident line names the list that answered, the world's included, and claims
a shifted total only when a shift was applied.

**A city walk is measured along the streets.** In settlement mode
`onPartyTokenMoved` measures a drag with `roadDistance`
(`battlemap/roads.mjs`), over the graph the road walls draw, so a party that
followed a curving avenue pays for the avenue and not for the chord across the
block it went round. Reach is one grid cell — geometry, not content: a party
within a cell of a street is on it, and BOTH ends have to be, or a walk off the
street into open ground costs more than the straight line across it. With no
roads drawn, either end out of reach, or the two ends on networks that do not
meet, the straight line answers as it always did, and the board records WHICH
happened (`measuredAlong`) so the tracker can say so. That record is the one
field a turn establishes and the stored board must not overwrite: `advanceRounds`
re-reads the stored settlement board to protect the holed-up day credit, and
carries `measuredAlong` across that re-read, or every city move would report as
a straight line however it was measured. The distance is taken in FEET through the scene's own
units, because the speed it is about to be spent against is in feet and a map
drawn in yards states its cell in yards.

**Where the party is standing is read off the map.** `effectiveWhere` answers
in three: a party holed up is holed up whatever it is standing on, then the
road under the token, then the picker. The DRAWN answer beats the typed one —
a Judge who laid an alley should not also have to remember to say so on the
panel — and the card and the panel both name the map as the source, because a
cadence that changed without a visible cause reads as the tick ignoring the
panel. The board keeps the road as a SNAPSHOT of what the map said for that
turn; it is not a second place to edit the map. Nothing but a street kind can
be read off a road: a wall flagged as a street is a street, and nobody is
hiding inside one.

**A turn is taken, not simulated.** `advanceSettlementTurn` is pure and owns
no dice; `settlement-turn.mjs` rolls them, writes the board and whispers the
Judge. Order matters inside the tick: the party MOVES, then the street gets its
chance — a turn spent walking into an alley is a turn the alley can answer for.
Being turned around in a city is known **at once**, unlike the wilderness,
which is why it reads as a warning on the panel rather than a secret. The next
board is written onto the LIVE record, not patched into the setting, because
the tracker is mid-tick holding the same object and its own save would
overwrite a second write.

**Holing up is the one rate no movement can report**, so it rides the world
clock instead (`creditHoledUpDays`, registered through `lib/world-time.mjs`'s
shared watcher). The board stamps the world time a stay is counted from and
moves that stamp forward by exactly the days it has **charged for** — not by
the days that passed. One credit rolls at most thirty days, so a calendar
dragged a year forward does not roll a year of dice in one frame; what is not
charged is not forgiven, the stamp stays behind by the remainder, and the next
advance charges the next stretch until the debt drains. The card says how much
is still catching up. `advanceRounds` settles that credit itself, immediately
after the world-time advance it makes and before it ticks, and takes the
credited board into the copy it ticks on. Its write at the end carries only
what that copy changed, and a turn moves neither the days nor the stamp, so the
credit would stand without the take-back; with it, the turn ticks on and
reports the board the record holds. A party that
walks back out into the street starts a fresh stay. A stationary party owes
nothing at the turn tick
at all — neither the street's throw, which counted by both clocks would come
round twice for one stay, nor the navigation throw, because a party hiding in a
room is not going anywhere it can fail to arrive at. Its turns still pass:
walking about inside is time, and the torch knows it.

**A stay's card draws what found them.** Each day of the stay that met its
throw draws one incident, listed on the card under a "Day N" row carrying the
event's own day number. The draw is the street turn's: `drawIncidentLines`
(`settlement-turn.mjs`) walks the whole `pickIncidentSource` order —
the hunted list, the quarter's, the zone's, the map's city list, the world's
imported table — through `rollSettlementIncident`, so a list that is gone,
a quarter's hand-over and the hunted line read the same on both cards. The
stay's hour is the one its cadence was resolved at (`boardNight` once, before
the dice), so every day of a stay is drawn by day or after dark together; the
events do not record an hour of their own. The party was indoors, so the draw
leaves no transient Note and the card has no promote button: both belong to the
street turn's card, which is where the party stood. A cadence nobody imported
draws nothing and the card carries no line for it, and a met day with no list in the
order says there is no incident table, in the turn's words.

The pickers ride the journey panel's own submit — `travel.settlement.*` field
names, applied by `applyTravelForm` — because an ApplicationV2 action fires on
click and a select bound to one never reports a change at all. They declare
STATE (the pace, the place, what the party knows of the way); nothing on the
panel advances the clock. `patchSettlement` is the same board from the api and
accepts the same pickers; the stay's own fields are not among them, because
the world clock owns those and a caller writing one desynchronises the stay
from the calendar it is counted against.

**The panel derives what the tick derives, from the same readers.** Headcount
is `realMembers` at both ends, so the blank ranks a Judge leaves in a marching
order cannot put a straggling tier on the panel that the turn never applies; a
stationary party is gated in the view exactly as it is in the tick, so it is
never shown a block rate or a navigation target it is not subject to; and the
tracker's "timed by blocks" claim is published by the view rather than
re-derived in the template from the block size alone, since the clock only
times by blocks when the map declared a size AND the registry priced the pace.

**A city turn's card cannot cost the turn.** The card is the last thing the
tick does and the only part of it that talks to the server — the incident
lookup reaches every RollTable compendium in the world — so it is written
inside a guard, per pack and as a whole. The turn is already resolved on the
record the caller holds; a card that cannot be written must not take the
blocks, the throw, and every other feature's bookkeeping down with it.

### The hour

Whether it is dark decides the cadence pair a street or a quarter answers with
and whether the two city lists add their after-dark figure, so the board
states **where the hour comes from** rather than the hour itself: `hour` is
one of `HOUR_MODES` — `clock`, the default, follows the world clock; `day` and
`night` are the Judge's word, for a table whose clock is not kept or a scene
narrated out of it. Nothing reads the field directly: `isNight(board, {dark})`
resolves it, and every consumer — the turn tick, the holed-up credit, the
panel's cadence line — asks that one function with the clock's answer in hand.

The clock's answer is `lib/world-time.mjs`'s `clockReading()`: the calendar's
hour against the two world settings that bound the dark, because Foundry's
calendar keeps no sunrise. A world whose clock keeps no calendar answers null,
which the board reads as **day** and the panel says so beside the picker, with
the two overrides as the way out. The pure tick (`advanceSettlementTurn`,
`advanceSettlementDays`) asks no clock and so also reads a `clock` board as
day: the live tick resolves the hour once per turn (`boardNight` in
`settlement-turn.mjs`) and hands the cadence in, which is the same seam a
Judge's drawn zone arrives through.

The panel prints the clock's reading under the picker — the time, and whether
that is day or night by the bounds in force — and, while the Judge has
overridden it, still prints what the clock says, so a board left on *After
dark* through a morning is visible rather than silent. Open party sheets
re-render on `updateWorldTime` while any formation is in settlement mode, so a
clock dragged past dusk moves the line and the cadence figures without a
reopen; the board is not re-written, because nothing on it changed.

### The districts

A **district** is a quarter of the city: a scene Region carrying an
`acks-extras.district` behaviour. It states two cadence pairs — an interval and
a target for day, the same two for night — the table its own encounters are
drawn from, a second table for a party being hunted through it, and one figure
for how it takes to strangers together with the street kind that figure applies
on. Every box is optional and a zero means *inherit*, which is what the layering
above then answers.

The reaction figure is the one number in the schema that is **signed, and never
inherited**. Zero is silence rather than a request for the layer beneath,
because a quarter with no feeling about strangers is a real answer and the
shared "stated" reader every other figure passes through reads zero as absence.
Its `reactionWhere` picker chooses between *anywhere* and one street kind, and
its choices are built by a function that localizes as it goes: core does not
localize a `StringField`'s choices, and the same function is called again when a
STORED value is validated — outside any guard — so one that can throw is a field
that can refuse to load. It answers with the key rather than throwing.

**A behaviour sub-type is spelled twice.** `module.json` `documentTypes` carries
the bare name and code carries the full one. The data model registers at `init`,
but `documentTypes` is read by the SERVER at world launch, so between adding the
type and relaunching the sheet works while every create resolves to an empty
array. Both Judge tools therefore report what they can confirm afterwards rather
than the size of the selection, and both say *relaunch* rather than *failed*
when `game.documentTypes.RegionBehavior` does not yet list the type.

**The two tools make a district out of whatever the Judge is already holding.**
Mark the Regions selected on the Regions layer, or enclose the walls selected on
the Walls layer — the pair `trap-walls.mjs` already offers a trap area, and
registered on the same `getSceneControlButtons` hook rather than under a control
of their own, because leaving a placeables layer releases its selection. Both
are idempotent, and say which happened: a region already carrying the behaviour
opens the one it has, and a wall loop already bounding a district hands that
district back. Neither touches a region's visibility — a trap is a surprise, and
a quarter the party is standing in is not.

**Being hunted is a fact about the board, not about the party.** `wanted` rides
the settlement board beside the pace and the place, and re-entering a city drops
it. It changes one thing: which table answers, a district's hunted table before
its ordinary one. The card's hunted line follows the incident that actually
answered rather than the source that was asked, so a hunted party in a district
with no hunted table is not told it was found by one.

The flag has two writers. The Judge ticks it on the tracker, and the factions
feed sets it: `hunt.mjs` asks the factions controlling the district under the
party whether any wants the party or a member (`docs/factions/MODEL.md`) and
`applyHunt` writes the answer onto the board — `huntRegion`, the district last
asked about, and `huntedBy`, the hunter's uuid, which the tracker and the card
name. The board is asked once per QUARTER: on entering the city and on a turn
that finds the party in a different district than `huntRegion`. While the party
stays, the Judge's own word stands, ticked or cleared; crossing into a quarter
nobody hunts in clears the name and leaves the flag as it was. Clearing the
flag by hand clears the name with it.

**Two figures, two owners.** A cadence resolves its interval and its target
independently, so `resolveCityCadence` returns a source for each
(`everyTurnsSource`, `targetSource`). One name over both credits whichever layer
answered last with the other layer's number — a zone stating only an interval,
inside a district stating only a target, printed the district's name over the
zone's figure. `cadenceAttribution` turns the pair into the one line the panel
and the turn card both print; it is named once because those two surfaces are
the ones in this feature that have already drifted, and it prints nothing rather
than half an attribution when only one of the two has a name to print.

**One reader answers where the party is standing.** `streetUnder(formation,
board)` takes the party's point, the road under it and `effectiveWhere`'s
verdict in a single call. The tick, the panel and a district's reaction figure
had each transcribed the same three steps, and three transcriptions of one
question are three chances to disagree about the same party.

**A district prices an influence throw through the roller's own hook.**
`district-influence.mjs` listens on `HOOKS.INFLUENCE_MODIFIERS` and pushes one
labelled entry onto the throw; the roller is another feature and knows nothing
about quarters, and the listener knows nothing about how the throw is built or
shown. The gate is by roll FAMILY and fails closed: the bare influence roll IS
the reaction roll and counts, an external mode counts only where it is
registered as REACTION, and a mode the listener has never heard of is refused
rather than inherited. Loyalty, morale and obedience are about someone already
known, not about how a quarter receives a stranger.

### Points of interest

A **static** point of interest is a place's own token on the city scene, and
the location feature owns what one is (`docs/location/MODEL.md` "A place on the
map"). What this feature adds is the surfaces that use one, and the two things
a city does with points that are not yet places.

**The panel names where the party is.** `buildSettlementView` reads
`placeUnderParty` for the place whose token the party is standing at and
`locationOfRegion` for the quarter's own place, each with an open button, both
through the location api rather than an import: the formation feature is
loaded before the location feature and reaches it late, at render.

**A transient point of interest is an incident's marker.** When the city turn's
incident throw matches a row, `whisperTurn` drops a Note where the party stood,
with no journal entry behind it — a Note that has none and was authored by a
Judge is one core shows to nobody else (`Note#isVisible`), so the marker is
Judge-only by construction. The flag under it carries the row's whole text, the
source and table that answered, the formation and the district, and an
`expiresAt` in world seconds: the world setting **Incident markers last**, in
city turns, and `0` drops none. `expireTransientNotes` runs on the same
world-clock watcher that credits a stay, so a marker goes when the calendar
passes it and never on a timer of its own. The turn card carries **Make it a
place** beside the incident line: the Judge names it, `promoteIncident` makes a
location actor under the quarter's place (else the city's) carrying the text as
its notes, drops its token where the marker was, and deletes the marker.
Dismissing one is deleting the Note. All of this is `poi.mjs`; the data half
(`poi-logic.mjs`) needs no world.

**The walk to a point of interest is priced by quarter, not by block.** The
panel's **Go to a point of interest** lists every visible place token on the
scene; the hop is classed by the District under each end — the same quarter,
two that touch, two that do not, or no quarter at one end — and the imported
`districtTravel` figure for that relation and the current pace is spent through
`advanceTurns` as an action — so the light burns, the stay credits, the street
throws on its cadence and the board's blocks line credits the pace's rate per
turn, as any turn does — after which the party token is moved with a
`TRAVEL_OPTION` the movement hook steps over (the `HALT_OPTION` shape) and the
clock's last position re-baselined, so the move is never measured a second
time and priced again by the streets. Two quarters touch when a corner of either outline lies within the join
tolerance of an edge of the other (`ringsTouch`), which is what two hand-drawn
regions along one street look like. A hop the figures do not price — no
figures, no figure for this pace, two quarters that do not touch, an end
outside every quarter — is refused with the missing thing named and the token
is not moved; the Judge drags it and the streets price the drag as they always
have.

## The weather

The day's sky is part of the travel record
([weather.mjs](../../scripts/formation/weather.mjs)): a temperature band
(day and night), a precipitation kind, a wind band — the same six-step wind
ladder the vessels sail by — and the FOOTING the weather has left on the
ground (mud that forms, freezes, thaws and dries; snow that lies and melts
to mud). The panel's three band selects work bare-handed: the band keys are
structural, so a Judge with nothing imported still declares the sky. With
the `weather` document imported, **Roll the sky** (and, when armed, every
day change of the world clock; End day only where the clock keeps no
calendar) generates it instead — three 2d6 throws under the Köppen climate
the country resolves for the party (§The country) and the season, the day's
temperature roll re-read at night under
its own modifier, freezing air turning drizzle to flurries and rain to
snow, still air turning them to mist and fog, and an optional fronts drift
sliding each day one step toward yesterday. What the sky is WORTH is
imported the same way: the thirteen mechanical conditions derive from the
bands and the footing, each multiplies the march by its `conditionSpeed`
factor (cumulative, one readout line apiece), a road drowns when its
imported row names an active condition, pavement alone lifts mud, and the
footing's thresholds (days to mud, to snow, to dry) are the `accumulation`
table. Every land vehicle in the train is asked against the footing —
wheels stop in snow anywhere and in mud off pavement — and the refusals
render on the panel for the whole table. The finished day's weather goes
into its log row, display fields only.

**What the sky does beyond speed** is the `conditionEffects` table, one entry
per condition read from the weather pages' own prose by the importer, and
[weather-effects.mjs](../../scripts/formation/weather-effects.mjs) merges the
day's conditions into one answer: throw penalties SUM across conditions (a
cold, rainy day pays both), a visibility ceiling takes the lowest stated feet
and a visibility factor the product, the air speed the lowest factor, a
night's needs the strictest, and the dust rule applies only on a ground its
entry names. Every reader takes the merged answer: the search, survey and
navigation throws and a tracker's help by the hour, the forage targets, how
far the party is seen from on the encounter card, the flier's storm, the
night's rest and the weather's toll. The list under the sky's chips shows
what today states, and a sky with conditions but no imported table shows an
empty list.

**The sky is cached, not stored.** It keys on `(calendarDay, climate, season)`
([sky.mjs](../../scripts/formation/sky.mjs)), so two parties standing in the
same weather read one roll, re-rolling a settled day is a cache hit rather than
new weather, and yesterday stays addressable for the fronts drift. The book's
fast-travel allowance — several hexes in a day keeps the roll unless the
climate changed — is the key changing, or not, and needed no rule of its own.

*The day* is the calendar day the world clock stands in (`calendarDay`), not
the End-day counter, which only numbers the log and the lost episode's drift
(the counter keys the sky only where the clock keeps no calendar). *The
season* is the calendar's when it maps: `effectiveSeason` reads the calendar's
season and maps it to a generator season by the world's *Calendar seasons*
setting, then by the season's name, then — for a calendar of exactly four — by
position; where none maps, the party's declared season stands, and the sheet's
season select shows the calendar's and is disabled while one does.

*One owner settles the day change.* The clock watcher calls
`settleAllOnDayChange`, and each journeying formation carries
`travel.weather.settledDay`, the last day settled. For every day crossed since
it, in order, the ground takes the finished day's bands (`advanceGround`) and,
with the generator on, the new day's sky is read from the cache or rolled into
it; the cache is written once, and the parties are planned apart (a throw
in one plan skips that party only) and patched together, every party in one
ledger write (`patchFormations`), the watermark guard checked inside the lock.
The one write is one failure domain: where it throws, no party is settled and
the watermark pays each back at the next day change. A mark that is
absent is stamped with today and settles nothing, so no formation is paid back
from the world's beginning; a day at or below the mark is a no-op, so a
dragged clock or a re-fired hook pays once. A formation not journeying is
stamped only. End day does not settle the weather where the clock keeps a
calendar: its jump to dawn crosses the day change, and with *Advance the
world clock* off it fakes no day, so the sky follows the real clock, moved by
whoever moves it. Where the clock keeps no calendar there is no watcher, and
End day settles its own day under the counter without touching the mark.

**The road is drawn, not picked.** On a scene carrying a route network
(`docs/battlemap/MODEL.md`), each step asks `stepBetweenHexes` and the answer
is the road in the map's reading of the hex (§The country), under the Judge's
word as every map reading is. The day also banks the BENDS — only the excess over a straight
crossing, so a road with no bends never shows a tax — and the readout carries
it beside the march rather than inside it, because the road's cost and its
benefit are different currencies and must read as two numbers.

## The encounters

The wilderness asks its own questions
([encounters.mjs](../../scripts/formation/encounters.mjs) the chain,
[encounter-card.mjs](../../scripts/formation/encounter-card.mjs) the table
side). One throw runs the whole chain in the rules' order: the territory
d20 on the column the party's territory, road and the night pick (a Column
Shift result walks one column right and rolls again), then a civilized
d100 on the terrain's column group, or a rarity d20 and the
terrain-and-rarity monster d100, or a terrain-encounter d12 — stood down
when the party is resting or retracing its own route. A terrain result the
chain knows by its common noun (`TERRAIN_FOLLOW_UPS`) goes on. It rolls each
sub-table it names on the die that table's own bands top out at, and a roll
on the last band of a table that climbs rolls the next one. Then it reads
each terrain lookup it names on the row the terrain pick gives. A result the
chain does not know stops at its name, for the book. A result it knows as a
HAND-OFF is a draw on the chain (`terrainEncounterDraw`): a double draws
twice, a double inside a double discards the pair and draws once
(`DOUBLE_ON_DOUBLE`), a monster result reads the territory's rarity column,
an either-or reads the imported share, and a despoiling draws one valuable
with its follow-ups. The draw is a tree; the card flattens it
(`flattenTerrainDraw`, `terrainDrawLines`) to three levels, and a budget of
eight draws (`DRAW_BUDGET`) ends a chain that keeps doubling with an
`exhausted` line. A share of zero reads as missing. Every band, name,
die and figure reads from the `encounters` registered document through
the terrain PICKS — a union vocabulary, because the book keys its tables
at three grains (eighteen biome-split monster sub-tables, seventeen
cover-split distance/evasion rows, eight civilized column groups); each
pick maps itself into all three, the travel ground derives a default, a
painted pick or the Judge's word names another (§The country), and a missing table — or a step the book
prints no row for, like a river's distance — resolves to a "draw from
your book" line, never a guess. A drawn creature resolves against the
world's actors and the imported library through the name-form fold, and
only when neither holds its keys through `lib/vocab.mjs`
`looseCreatureName` over both together (a family's head, the singular or
plural, a word cut short, the first words of a longer name; the last two
only when exactly one name fits), so an exact match anywhere outranks a
loose one; a cell that fits two names, or none, stays the printed name, and
the whole chain lands as ONE Judge-whispered card: every roll shown, the
encounter distance (each side's own terrain when they differ, the longer
roll detecting, capped by how far a formation of that many heads can be
seen), the party's evasion target with the modifier lines that apply, and
the hand-off — detection and surprise resolve on the SYSTEM's own Surprise
Matrix at combat start (core owns the matrix, the rolls and the evade
permission; nothing here re-derives them), and reactions with the
influence tools. Cadence: the party sheet's Encounter throw tool always; under
the `travelEncounters` world setting (on by default) every cadence unit
walked — a hex crossed on a grid drawn at the imported frequency's width, or
that many miles on any other map (§The journey) — throws as it is walked,
day or night read from the clock, and End Day rolls the finished day's owed
throws from the imported frequency table — one per hunt or search hour, the
camp's resting cells, a night cell counted in nights gated on a die of that
many sides. Managing traps is a declared count rather than a slot: End day
owes one throw per imported batch of the day's count plus the carry of
earlier days, writes the remainder back as `travel.trapsCarry`, and a cell
the book prints as none clears it.

**When, where, and what the sky adds.** An encounter that is not "none" says
where in its period it falls (`encounterWhen`): the mile of the hex on a die
of the cadence's miles, the turn of the hour on a die of the hour's turns, the
hour after dawn or dusk on a die of the clock's span, and the night of a rest
period on a die of its nights; a per-attempt throw places nothing. A terrain
encounter on a scene is left at the party's true point as a persistent
Judge-only Note (`markTerrainEncounter`; the `wilds` flag names the outcome,
the result and the formation), and a hazard row prints the trap equivalent
its imported row names. The card's visibility line takes the sky's ceiling
and factor after the size scale, and chips carry the sky's missile and
listening penalties and the dust wind's speed, so the Judge resolving the
meeting has them to hand. The card also says who saw whom: `detection` is fed
the very distance the card prints (`partyRoll`), capped by each side's
visibility, and the card names whether the party saw the creatures and
whether they saw the party, with the opening distance when the sky pulled it
in. The light is daylight at every hour (ROADMAP, *Who saw whom after dark*).
The message keeps what the card printed in `flags["acks-extras"].encounter`
(formation, hex, activity, night, terrain, outcome, creature, distance, start,
both sight results, light, evasion target and the period lines' keys), so
anything reading the log later does not parse the HTML.

**The delve's wandering throw.** Every completed dungeon turn counts toward
an encounter throw (`onTurnCompleted` in
[turn-engine.mjs](../../scripts/formation/turn-engine.mjs)). The throw takes
four figures: its die, the turns between throws, the target that meets a
monster, and the dice of the encounter distance. `getEncounterParams` takes
the interval and the target from the first layer that states each: the
Encounter Zone under the party token (0 inherits), the world settings
`encounterEvery` / `encounterTarget` (blank inherits; an interval of 0 turns
the automatic throw off), then the imported `delveEncounters` document
(`importedEncounterCadence` in
[constants.mjs](../../scripts/formation/constants.mjs), JJ p. 36). The die
and the distance dice have only that document, whose four scalar tables a
Judge's override layer replaces one at a time; a dice table is read back only
as `NdM` or `NdM*K`, rebuilt from its integers. Without a die, an interval or
a target the turn counts nothing toward a throw and schedules none, and the
party sheet's Encounter throw tool throws nothing and shows no notice.
Without distance dice an encounter still stands and its minute
is still rolled, on the turn's own length (the rounds to a turn);
no distance is rolled, and the card carries the minute alone. The throw card's die,
target and rolled distance each carry a tooltip naming the layer they came
from, and the page for an imported one (`cadenceProvenance`). The throw is the
die as stated: the party's light and pace add nothing to it. The card's
signature line only reports whether a light is visible and whether the party
is hurried, for the Judge's surprise and earshot rulings.

**Zones on a journey.** An Encounter Zone region changes a journey's throws
where the party really is: `journeyZones` reads every zone under
`truePartyPoint` — the lost episode's shadow while one stands, the marker
otherwise — and composes them field by field (`composeZones`,
[zone-layers.mjs](../../scripts/formation/zone-layers.mjs)): for each of
`tableUuid`, `encounterTarget`, `journeyCadence`, `dayThrows` and
`nightThrows` the SMALLEST zone that states the field wins it (area by
`regionArea`, core's `region.area`: shapes merged, holes subtracted; ties go
to scene order), and a zero
or blank states nothing. The delve takes the first zone under the party token
(`findEncounterZone`) and composes nothing; the journey never reads
`encounterEvery`, which is in dungeon turns.

- **Target.** A composed `encounterTarget` replaces the territory d20 with a
  throw against it on the delve's imported die (`delveEncounters` `die`, JJ
  p. 36, read by `importedEncounterCadence`; `postEncounterThrow` passes it as
  `zone.die`, `runEncounter` stays pure): a hit is a monster encounter, a miss
  is none, and the territory step is a skipped marker. The card shows the zone
  throw in place of the column rolls, the die's tooltip naming the page it was
  read from, a Judge's override, or, with nothing thrown, JJ p. 36 alone; the
  target's names the zone that set it. With no die imported (or one
  `rollDice` cannot read) nothing is thrown and no die stands in:
  `chain.zone` is `{ok: false, target, missing: "delveEncounters.die"}`, the
  chain has no outcome, the card posts the zone line and the zone-throw line
  with the die and roll blank and nothing below, and `flags.encounter.outcome`
  is null.
- **Table.** A composed `tableUuid` takes the creature step of a creature
  outcome (`chain.zoneDraw`): after a territory monster outcome's rarity, or
  straight after the zone's own hit. `postEncounterThrow` draws it with
  `drawQuietly` and lists the drawn rows on the same card — a row naming a
  document links it, a blank row says the Judge fills it — and a uuid that no
  longer resolves gives the missing-table line naming the zone. Terrain
  outcomes and the distance roll are unchanged.
- **Cadence.** Blank inherits the per-unit throws. `entry` throws nothing per
  unit inside the zone and once when the party crosses into the zone that
  states it: `spendJourneyMiles` keeps the ids of the zones the party stood in
  after each spend in `clock.zoneIds` (written only once a party has stood in
  one) and throws when that zone was not among them. `periods` throws nothing
  per unit; at End Day `rollDayEncounters` throws `dayThrows` times (as travel
  on a day that travelled, as rest otherwise) in place of the day's hunt,
  search and resting-day cells, and `nightThrows` night throws in place of the
  resting night; a count of 0 leaves its half to the imported cells. Under
  both, `acksExtras.hexEntered` still fires per unit, with `throwOwed: false`.
- The card names the zones that supplied a field on a line of its own.

## The crossing

The party's way over one obstacle or one gap, a member at a time (RR ch. 6,
Spelunking and Jumping and Leaping). It is a section of the party sheet's
Dungeon tab, `formation-crossing.hbs`, drawn from `buildCrossingView`
(`crossing.mjs`), which `buildFormationView` places on the tab's context beside
the turn plan. The rules are `crossing-logic.mjs`'s (no Foundry, no dice); the
state, the roll, the card and the view are `crossing.mjs`'s.

**Who sees what.** A seat that owns the party actor (`canSetup` in the view,
the actor's `isOwner`, true for a Judge) always has the begin row: a kind pick
(the six obstacles, a jump, deep water and a squeeze) and Begin. While a
crossing is open every seat has the member rows, and a seat that owns the party
actor also the setup fields (length, depth, rope fixed and the Judge modifier;
for a jump, gap, run-up, precarious, charging, the depth a fall over empty space
is figured on and the rope a climb up from the edge reads; for deep water the
water conditions, the penalty pick and its larger figure and the movement; for a
squeeze the Shape and the length) and *Throw all* and *End*. A seat that does
not own the party actor has no section while none is open and no setup field in
the DOM while one is, and where the crossing is deep water it reads the penalty
in force in place of the pick. The member rows' own presses follow the member's
ownership (§The party owner's and the member's presses). A stack standing for
several bodies has no row.

**State.** The party actor's `flags["acks-extras"].crossing` holds the setup
(`id`, `kind`, `length`, `depth`, `ropeFixed`, `judgeMod`, `judgeModBy` (the id of the user who typed the modifier, cleared with it), `gap`, `runUp`,
`precarious`, `charging`, and for deep water `penaltyPick`, `penaltyLarger`,
`waterCold`, `waterRough`, `waterFast`, `movement`) and `members`, one record per actor id: `covered`,
`throws`, `state` (`climbing`, `across`, `fell`, `stalled`) and `last`, the
throw's total, natural result, success and the imported words, and, for a Climbing
holder on an obstacle that prices a pace, `pace` ("The climber's pace"), and, on an
obstacle, `elapsed` and `timed` ("The rounds an obstacle spends"); the setup also
holds `rounds`, the whole rounds paid to the clock. Begin replaces
the whole flag with a fresh id and no members and End unsets it. Every other
write is a dotted path: a setup edit writes the keys it changed (a blank number
unsets its key) and a throw writes `crossing.members.<actorId>`, so neither
drops the other's write. A throw rolls, reads the flag again and writes only if
the crossing it rolled for still has its id; an in-flight set keyed by crossing
and member refuses a second throw for the same member until the first has
landed. A write unsets the records of members the party no longer holds. The
crossing does not close when the party moves; End closes it. A setup edit is
written direct, from the client of a seat that owns the party actor
(`applyCrossingForm` tests the actor's `isOwner`); every other write, a member's
record, Begin and End, is a GM client's.

**Held conditions.** While a member is on an obstacle (`climbing` or `stalled`)
the crossing holds on the member's body the statuses the Spelunking grid names
for the obstacle (`CROSSING_STATUSES`; today `vulnerable`, from the grid's
helpless row through `readThrow`'s `vulnerable`, keyed on the obstacle as
planned, so a fixed rope reads the easy climb's row). They are held conditions
(`lib/held-condition.mjs`): one effect per crossing and status, whose marker
`crossing:<crossing id>:<status>` (`crossingHeld`) is the only thing a hold or a
release reads or writes, so the same status from a hand, a spell or the mapper's
kit stands untouched and is counted once with it. The body is `carriersOf`: a
linked member's world actor, an unlinked member's deployed token's actor. A row
with the figure not imported, or not a boolean, or false for the obstacle holds
nothing. `clambering` is not held: the catalogue (`lib/conditions.mjs`) and the
pages it follows (RR Appendix B, ch. 6) make it a state toward a target creature, not a climber's on a face.

`throwFor` writes the member's record first and then the hold, on the GM client
that executes the throw, so a relayed player's throw holds it too. The hold is
released when a throw leaves the member `across` or `fell`; at End, for every
member the record names (the party's body for one it still holds, the world
actor of the id for one it dropped); when `pruneMembers` or a write's own prune
drops a member; and at Begin, which takes off any crossing-held effect whose
crossing no party has open (`releaseStrays`; another party's open crossing is
spared). A member removed from the party mid-crossing keeps the effect until the
next press, the next write or End. The row's chip (`obstacleRowView`) is read off
the member's body, so it stands only while the effect does, and an across or
fell row shows none; its tooltip says this crossing holds it and names the
imported page. A held effect refuses a hand-delete under the label
`ACKS-FORMATION.heldCondition.owner`, shared with the mapper's kit.

**A row.** `rowFor` reads one member for the seat looking: the Climbing check
through `resolveCheck(actor, CLIMB_CHECK)`, whether the member holds Climbing
(the capability or an ability of that name, the union `swimming.mjs`
`holdsSwimming` reads), the party's own standing (left behind, detached, down)
and, for a jump, the actor's Dexterity score (a monster's entered one, or none,
so the jump takes the creature's assumed score), level, Acrobatics and carried
stone (`carriedLoad`'s share for a Carrier, else the member's own encumbrance;
a Carrier's base is a character's encumbrance and a monster's own pack, items
and coin, through lib's `loadStone`).
`memberRow` and `jumpRow` answer what the seat may do (`can`, `warn`,
`refusal`); the view and the throw take those and derive nothing of their own.

A refusal has a class that decides who it stops (`crossing-logic.mjs`): a seat
refusal stops the seat it names, a permission refusal stops a player and warns
a Judge, an absence refusal stops every seat. A refusal with words is shown as
text on the row (`crossing.refusal.*`); an absence has none, only a blank
figure and the page reference. The Adventuring column of the imported table
says whether a member who holds no Climbing may try (a holder's Permitted cell reads "May try" whatever the column says, since `memberRow` plans a holder as permitted) and is never read as the member's figure: a
member with no figure of their own has a blank target.

**Throwing.** `throwFor` runs on a GM client: one d20 for one stretch, read by
`readThrow`, placed by `stepMember`, written, and posted to the Judges with
`renderRollCard` and `postToJudges`. A Judge's press over a permission refusal
warns, throws on the member's own figure and marks the card as thrown over a
refusal. The card prints the imported outcome words escaped, with
`outcomeProvenance` as their tooltip, says how many stretches are covered, and
reports a fall's distance and dice (`fallFromClimb`) without writing a hit
point. A crossing posts no damage, and a throw on an obstacle spends rounds on the clock ("The rounds an obstacle spends"); what it holds
on a member is *Held conditions*, below. `throwAll` throws for each member whose row allows it with no warning; for a press declared by a user who is no Judge (`asUser`) it throws only for the members that user owns, each row read with `judge: false`, and counts no other member as left.
A jump row is `canClear`'s verdict and range for the member, blank until a
gap is set, fed with the member's own Dexterity, level, carried stone and
Acrobatics and the setup's run-up. Its verdict is shown first; the press that
follows is the attempt (*The jump attempt*, below).

**A jump's landing.** Where the setup marks the landing precarious, or the jump
charging, `landingRow` (`landingSave` plus the row's refusals) offers the
landing save on every member's row, and a plain landing offers nothing. The
save inherits the row's refusals: an unreachable gap warns a Judge and stops a
player, and a jump whose figures are not imported stops every seat.
`landFor` (GM client) rolls it through the system's own `rollSave` on the
member, passing the press's event so the system's skip-dialog key reads from
it; the module rolls no die of its own, and the system's save takes no bonus
argument, so a situational bonus is the dialog's field. What Acrobatics is
worth to the save is passed in as `NO_ACROBATICS`'s zero. The system's own
card follows the roll mode its dialog took; the crossing adds a card to the
Judges with the total. After a failed save the member's owner picks a footing on the
row (`FOOTINGS`) and `reportLanding` posts `landingOutcome` (`landingFailure`
with the setup's depth as the fall's distance, which a fall over empty space
without a depth names as unknown) on a card to the Judges. Both are the member's owner's presses (§The party owner's and the member's
presses), and neither writes a hit point or a condition (the footing pick writes the jump record, below); a seat that owns neither the member nor the party reads that a save is asked for and has no press. The landing save
press stands until an attempt has been made on the row; the footing pick
remains after it, as the override of the footing the attempt reached:
where the member has made an attempt the pick is written to the record
(`jump.footing` and the state `FOOTING_STATE` gives it) and the row, its
Climb up button and its state read it (`withFooting`); a pick on a member
with no attempt has no record to write and is reported alone. A pick is
refused as busy while a press for the member is in flight.

**The jump attempt.** `jumpFor` (GM client) answers the Attempt press on a
member of an open jump. Every check comes before the first die: the row read
for the seat, a gap set, the crossing's id, and where the landing asks for a
save, the member's save cell and the imported shortfall die. An absence refuses
every seat, a Judge included, and rolls nothing (`absence`, with no words); a
permission refusal (a gap out of reach) blocks a player and warns a Judge. The
die is the single die `jumpFaces` reads; `jumpAt` carries a face through the
same score and conditions `jumpDistance` reads its range from, so a rolled
distance lies inside the row's range and the faces that reach the gap are the
ones `canClear` counts. A distance that reaches the gap lands. Where the
landing asks for a save it is core's own `rollSave` on the member, and a pass
is the total reaching the target `saveSpec` gives (the stored figure less the
conditions' and records' shifts, the figure the system's wrapped roll is made
against); a failed one rolls the imported shortfall die for the feet the jumper
slips back. `jumpResult` sets the jumper against the far edge: the distance
less the slip less the gap is past the edge (solid ground, prone, across),
exactly on it (the edge, hanging) or short of it (empty space, a fall of the
setup's depth with the imported dice, `landingFailure`'s). A distance that does
not reach the gap rolls no save and no slip and falls short over empty space.
How a jump decides among the three footings is not on the page, so this is the
crossing's reading, and the Judge's footing pick stays beside it.

The member's record gains `jump`: `{face, distance, gap, clears, save: {total,
target, passed}|null, slip, footing}`, beside `state` (`across`, `hanging`,
`fell` or `landing`), `covered` 0 and `throws`. `jump.distance` is the feet
the jump covered; the crossing tracks no rounds and spends none, so a reader of
the round's movement takes it from there. A dialog dismissed on the save keeps
the rolled distance and leaves the state `landing`: the next press is the same
press and finishes the save without rolling the die again. The row shows
"Rolled N ft, clears or short", the save's total against its target, "short by
N ft" with the footing and what it costs, and the state, each with its working
and the imported page as the tooltip. The card goes to the Judges, a row for
the distance against the gap, a row for the save, a footnote for the slip, the
footing and a fall's figures; hit points are untouched. On the card the
distance's tooltip is the die's face, its parts and the page, and the gap's is
the Judge's setting and the page.

**The climb up.** A jumper left hanging has the climb up to make, in place of a
second jump. `climbUpRow` is `memberRow` on `HANG_CLIMB` (one obstacle, held in
one place; the page prints no column for climbing back up), a stretch long,
the jumper's own figure the target, a fixed rope (the setup's) making it the
easy climb; `jumpFor`'s `climbUp` step throws it through the same
`rollStretch` as an obstacle's stretch, `stepMember` placing the result, so a
make is across, a miss that holds on stalls (the jumper is still hanging and a
Judge may rule another), and a fall is the setup's depth (`fallFromDepth`). A
Judge is warned where the grid refuses the member and a player is blocked, as
on any climb. The climb up holds no condition: a jump applies nothing to a
member's body, so `rollStretch` is told not to hold or release (`hold:
false`), whatever the grid's Vulnerable row says of the sheer climb.

The row's result line keeps the landing's footing ("An edge": where the jumper
landed is history) and its outcome follows the climb up once one has settled
the member: a record that is across or fell on a footing of the edge got there
through the climb up (a landing or a footing pick on the edge always leaves
the member hanging), so the outcome reads "Climbed up" or "Fell", a fall shows
the setup's depth with the imported dice (`fallFromDepth`), and the tooltip
adds the climb up's throw. A stalled climb up reads "Hanging" still.

**A swimmer's row.** Deep water is a crossing kind of its own, `swim` (`SWIM_KIND`),
and a row of its own, `swimRow` in `crossing-logic.mjs`. It prices the round's
throw through `swimmingThrow` on the member's carried stone, the water penalty and the
conditions ticked as its reason, and `holds` (`holdsSwimming`) is what lets a
target of nothing or less skip the throw (`skip: "proficiency"`); a member who
does not hold Swimming throws at any target. A creature with a swim speed of its
own (`ownSwimSpeed`: the `swim` row of a monster's Speed table) takes no throw
(`skip: "swimSpeed"`) and paces at that row. The penalty is none, an imported
step (`swimWaterPenaltySteps`) or a figure larger than every step
(`waterPenaltyAllowed`), and with no steps imported any size stands; any other
size is a permission refusal, which stops a player and warns a Judge, and a
holder's bonus not imported is an absence refusal that stops every seat. The pace
is the imported share of the member's combat and running speeds (`swimSpeedShare`),
each null while it is unknown. A monster's stone is the load it carries (lib's
`loadStone`, its own items and coin, with a carrier's share), named as that
source in each part's tooltip; where lib cannot read a load the monster has no
stone, its throw is refused for every seat with no words and its row shows a
blank target whose tooltip is the page. Each figure that is not imported
reads null and is named in its own `unknown`; only the throw's own figures refuse
the row. Each carries the `{key, value}` parts a tooltip lists.

**Drowning is a crossing status.** A failed throw writes the member `drowning` with
one round counted (`drownedRounds`), and the crossing holds the condition on the
member's body through the held-condition path the obstacles use
(`CROSSING_STATUSES`, `heldAfter`), so End, a haul and a member the party drops
release it with the rest. The condition implies Vulnerable (`lib/conditions.mjs`),
so the row's Vulnerable chip is read from that implication and no second effect is
held. A drowning member takes no throw and no pace on any seat: the refusal is a
seat refusal, and a Judge is refused as a player is. Their row carries the breath
and the sink rate (`drowning`), the breath left, and the stone a rescuer lifts
(`rescueStone`: the body and a share of the gear). A monster's breath carries a
Constitution part only where a Judge entered the score (`lib/actor-read.mjs`
`enteredScore`); a blank field gives none. No control moves a swimmer
across: a swimmer's arrival is the Judge's call (ROADMAP).

**The setup and the rows.** A swim crossing's setup holds `penaltyPick` (`none`, an
imported size as its string, or `larger`), `penaltyLarger`, the three water
conditions (`waterCold`, `waterRough`, `waterFast`), `movement` (`combat` or
`running`, for the whole crossing) and the Judge modifier. `swimPenalty` and
`swimConditions` read them; `applyCrossingForm` writes them from the form by the
same dotted paths as any setup field. The view's `swim` object carries the pick's
options (each built with its own `selected`: Foundry has no helper for it, and the
value of an option is the imported size, never its place in the list), the line a
seat that cannot set up reads instead of the fields ("Penalty in force …"), and
the round of the running fight (`crossingTurn`: the combat in which a combatant
stands as the member, `standsAs`). A row shows the target or "No throw", the state
(Afloat or Drowning), the pace for the movement picked (running reads "Cannot run"
for a member a condition forbids running to), the breath and the sink rate of a
drowning member, the Vulnerable chip, the last throw and, to a drowning member's owner, the haul.
Each figure's tooltip names its parts with the member's own numbers and ends on
the page its import cites; a figure nobody imported is blank and its tooltip is
the page alone. "Cannot throw while drowning" is worded to a player's seat only.
Every row carries `data-press-home`.

**Rescue.** A drowning member names a rescuer (`setRescuer`): the member's record
takes `rescuer`, the rescuer's `hauling`, and a rescuer named before is let go in
the same write. `rescueCheck` is the question: a rescuer is not the drowning
member, is not drowning, is not down, left behind or detached, and is not already
carrying another (`rescueRefusal`). A rescuer who is the member or is drowning,
and a member who is not drowning, are refused for every seat. A rescuer who is
down, left behind, detached or busy (`rescueIsCircumstance`) blocks a player and
warns a Judge: a player's Rescuer select does not list such a
member and `setRescuer` refuses the relayed request, while a Judge's select lists
them and `setRescuer` warns in the refusal's words (`crossing.relay.rescue*`),
writes the link and lets go the body a busy rescuer held. The rescuer's own throw is then priced with the body's stone
added (`hauled`), a rescuer whose throw fails lets the body go, and
`haulToSurface` (a GM client's work; the Haul button is the drowning member's owner's, relayed as the `haul` step) brings the member afloat with
no rounds counted, every link gone and the held drowning released. The select is a
staging pick (`data-pick="crossing-rescuer-<id>"`), so its change is no form
submit; `bindCrossingRescuer` listens on it and the Judge's seat writes, a
player's seat relays. A player names only a member they own as the rescuer, or
clears the rescuer they own, and never replaces a rescuer another seat owns: the
relayed `crossing` request names step `rescue`, carries the rescuer's actor id
(or, to clear, the named rescuer's, with `clear`) so the owner check is the one a
throw has, and the drowning member in `drownedId`. The GM client checks it again
(`rescueStep`), declares it publicly once `setRescuer` has taken it, and words a
refusal with `crossing.relay.rescue*`.

**The driver.** `crossing-driver.mjs` is registered at `init` and acts on the
primary GM's client alone. When a turn begins in a fight it finds the swim
crossing's member whose token is the current combatant's and, for one afloat with a
throw left, posts the prompt card (`crossing-prompt.mjs`) to the member's owners and
the Judges, once for each round (`promptedAt`); nothing rolls by itself, and the
card's Throw, or the row's, rolls (`thrownAt` keeps a round to one throw). For a
drowning member it counts one round (`swimTick`, `drownedAt`), and reports the round
the breath runs out once (`breathOut`) on a card to the Judges: hit points and
defeat are the Judge's to write. A turn that is a step back or a re-sort acts on
nothing, and outside a fight nothing is counted.

**A player's throw.** A player throws for the members they own and no other. The
press reaches `requestCrossingThrow` (`player-requests.mjs`), which reads the
row for the seat, says a refusal where it has words and otherwise relays
`crossing` with the formation id, the crossing id the seat saw and the actor id,
and, over a gap, the step pressed (`attempt` or `climbUp`) and nothing else; the
player's client never writes, rolls or posts. The GM
client's `executeRequest` case checks again, in this order: the requesting user
owns the member (`userOwnsMember`, against the sender the server attests, and an
actor id must be named); a crossing is open and its id is the one sent; the row
read with `judge: false, owns: true` allows the throw, so a permission, absence
or seat refusal stops a player where a permission refusal only warns a Judge;
and no throw for that member is in flight. The in-flight key is claimed in the
same synchronous run as the checks, and `announceDeclaration` runs after it and
before the die (`throwFor`'s and `jumpFor`'s `beforeRoll`), so a refused or busy request
declares nothing. A relayed attempt's landing save carries the system's skip-dialog key, since
its dialog would otherwise open on the Judge's seat for a save nobody there is making. A pass posts the public declaration and the card goes to the
Judges as for a Judge's throw. A refusal is whispered to the requesting user
with `crossing.relay.*` or `crossing.refusal.*` words, and an absence refusal,
which has none, is not whispered. Two requests for two members interleave and
both land, since each writes its own member's path; two for one member land once
and the second is whispered as busy. `buildPlayerPanel` carries `canCross`, true
where the seat owns a member whose row allows a throw in an open obstacle
crossing, or an attempt or a climb up in an open jump, read from the same rows
the section draws.

**The party owner's and the member's presses.** Two relayed shapes, each
checked again on the GM client against the sender Foundry attests. *The crossing
as a whole* is `crossingRun` (`crossingRunRelay`, `player-requests.mjs`): `step`
is `begin` (with a `kind` of `CROSSING_KINDS`), `end` or `throwAll` (the last two
naming the open crossing's id); the sender must hold OWNER on the party actor
(`testUserPermission`); a stale id, or a crossing that is not open, refuses. The
steps call the Judge's own `beginCrossing`, `endCrossing` and `throwAll` with the
sender passed in, never read `judge` and never pass an override. `endCrossing`
refuses a sender who is no Judge while a member is stuck or drowning
(`heldMembers` names them, and the seat is told; the Judge's End still warns
and goes ahead), and `throwAll` throws only for the members the sender owns.
Each press that acts is announced once, with the sender's name. *A member's own
landing and haul* are three more steps of the existing `crossing` request,
`land`, `footing` and `haul` (`landingStep`), under the member-owner test a
throw has: `land` is `landFor` on the GM client with the system's skip-dialog
key on its event (no dialog opens there, so no situational bonus is offered) and
the row read with `judge: false`; `footing` (one of `FOOTINGS`, else refused) is
`reportLanding` with `judge: false`, which refuses wherever the Judge's own
reading of the row would warn; `haul` is `haulToSurface`, and a member who is not
drowning is refused (`notDrowning`). The seat reads the row first
(`requestCrossingLanding`) and says a refusal it can see without sending. The
Roll press is drawn on `canRoll` (the member's owner, and the row, read for that
seat, allows it), the footing pick on `canReport` (the member's owner, whatever
the row reads) and Haul on `canHaul` (the member's owner, and the member is
drowning). The Judge's modifier is offered on every setup; the id of whoever
typed it is stored beside it (`judgeModBy`, written and cleared with it), and
the field's tooltip and the modifier part of every target's tooltip say "Set by
<name>" for a player and "Set by the Judge" for a Judge, an id no user holds, or
none (`judgeModSetBy`).

**Tooltips.** A target names the figure's source, each part with the page its
import cites, and the Judge modifier; a permitted-or-not and a stretch count
name the imported page; a fall names its parts and the imported dice; a landing
save names the save and a bonus where one is held, then the page; a jump
names the parts of its distance. A figure nobody imported is blank and its
tooltip is the page reference alone, which `lang/` ships.

**Layout.** The section renders inside the mode part, which scrolls at its
root, so a press keeps the scroll. A label wraps its control, a glyph is
`inert`, and the rows' names take `minmax(0, 1fr)`. `PartySheet` is not a frame
sheet, so `lib/press-focus.mjs`'s `PressFocus` is wired by hand: a capture
click on the root notes the press and `_postRender` restores focus to the
pressed row's button, which carries its member's id on itself.

### The squeezer

A squeeze is a crossing kind beside the obstacles, the jump and the swim
(`SQUEEZE_KIND`, the Squeeze · chokepoint pick). Its setup is the party actor's owner's, a Judge's included:
Shape (Chokepoint or Squeeze; a new crossing starts on Chokepoint), Length (ft)
and the Judge modifier, each written by its own path like any setup field. A
member is `squeezing`, `stuck` or through (state `across`, drawn "Through");
the record also keeps `covered` (feet), `throws`, `tries` and `plight` (failed
pushes), `last`, and the stamps `thrownAt` and `promptedAt` the driver reads.
`squeezing.mjs` owns the procedure and `crossing-logic.mjs` `squeezeRow` the row.

- **The squeezing throw** is a bare d20 against the stone carried (a monster's
  stone is the load it carries; one whose load nobody can read gets no throw for
  any seat), less Contortionism's
  imported figure for a holder and the Judge's modifier. A holder whose figure
  is not imported has no target. A squeeze with no length set has none either,
  nor has one whose member has no combat speed (the row lists `speed` among its
  unknowns); a chokepoint needs neither. A chokepoint whose set length reaches the
  imported chokepoint figure is a permission refusal: a player is stopped and a
  Judge is warned (the figure only compares; with it not imported the
  pick stands).
- **What a made throw does.** On a chokepoint the member is through. On a
  squeeze the distance a success carries is `squeezeAdvance`: the member's combat
  speed in feet per round (`memberSpeeds`, as the swim rows read it), the move
  they make that round, since the page names no distance for a made throw
  (DECISIONS 2026-11-18). A speed of 40 on a 100 ft squeeze covers 40, 80, then
  100 and is through on the third made throw. The covered figure's tooltip names
  the speed. An escape carries the member by its own imported distance. A miss
  is no progress for the round. A result inside
  `squeezeBotchBand` (the highest face of a band that starts at the die's lowest;
  imported by the `squeezingProse` recipe's `botch` window and read through
  `formationValue` like the other figures, null until set, and then nothing
  botches) leaves the member stuck with no escape tried,
  whatever the total reached.
- **End** releases every held condition, and the Judge is warned, naming them,
  of each member still stuck or drowning (`endCrossing`); a press by a seat that is
  no Judge is refused while a member is held, with the same names, and writes nothing.
- **Stuck** is a held condition of the crossing (`CROSSING_STATUSES` gains
  `stuck` last, since the slot is in the effect's id); the catalogue's own
  closure adds Vulnerable, which the row draws as an implied chip. It comes off
  when the member escapes, comes through, is dropped or the crossing ends.
- **The two escapes** exist for a stuck member alone, each with its own target
  on the row. The wiggle back is core's own `rollSave` for the Paralysis save:
  core takes no modifier, and reads the stored figure before it awaits, so the
  stone and the failed pushes' penalty are held on that figure for the call
  (`withSaveShift`) and the figure is restored. The push forward is a d20 against
  the member's `resolveCheck(actor, PARTY_CHECKS.dungeonbashing)` raised by the
  stone and the penalty and lowered by Contortionism, the member's Strength
  (`bashStrBonus`, the one definition a Dungeonbashing throw reads; a monster's
  is its entered score's, none while the field is blank) and the Judge's modifier. A success ends
  the condition: the wiggle retreats the member by the imported escape distance
  (never past the start), the push advances them by it and is through at a
  chokepoint or the length. A failed wiggle counts a try; a failed push counts a
  try and worsens the plight by one imported step, which both escapes carry
  until a success clears it. A step not imported refuses the next attempt; no
  failed push, no step owed.
- **Contortionism is counted once per throw**: in the squeezing throw and the
  push by the imported figure, and in the wiggle not at all: the ability's
  effect is a situational modifier no seat applies to the save today (DECISIONS;
  ROADMAP). The Dungeonbashing
  figure carries none of it (the ability's effect targets a save).
- **Once for each round.** In a fight a member who has thrown or escaped has
  nothing left until the round changes (`thrownAt`). The driver
  (`crossing-driver.mjs`, the same listener as the swimmer's) posts the squeeze
  prompt at a squeezing member's turn and, at a stuck member's, an escape prompt
  with one button for each way out and no target; each is guarded by
  `promptedAt`, and a press from the card, the row or a relayed seat is
  `throwFor` with its step. The relay carries `wiggle` and `push` as steps of
  the crossing request and the GM client reads the row again for a player's seat.
- **Seats.** A permission refusal (a member who is down, left behind or
  detached, a chokepoint set at a squeeze's length) stops a player and warns a
  Judge, whose card says it was thrown over a refusal; an absence refusal (a
  stone, a Contortionism bonus a holder needs, a length, the escape distance, the
  step, the Dungeonbashing figure, the save cell) stops every seat and rolls
  nothing. Every figure carries its parts and page in its tooltip and is blank
  with the page alone where nothing was imported.

### The rounds an obstacle spends

A throw on an obstacle puts rounds on the party's clock. `pressRounds`
(`crossing-logic.mjs`) answers the time of one throw from where
`stepMember` left the member, and `crossing.mjs` keeps it and bills it.

- **A press's time.** A made throw covers one stretch and spends that stretch's
  feet (`stretchFeetAt`: the imported stretch, or what is left of the length for
  the last) over the rate's feet per round. A fall spends none. A miss that
  covers ground spends at the grid's failed-throw row (`progressRate(kind,
  "fail")`); a miss that covers none spends the outcome's imported `rounds`.
  A blank length, a rate or duration not imported, or a speed the member has
  not, spends nothing: no stand-in figure.
- **The rate (`pressRate`).** The base pace is the exploration-speed cell of
  `paceRates(kind).normal` over the rounds to a turn, the way a drag of the party
  token is billed; `faster` and `fastest` are their own cells, each a share of
  the speed it names (exploration is a figure per turn, combat and run per round).
  A rappel prices no pace and reads the grid's success row. A member's speeds are
  `memberSpeeds` (`crossing.mjs`), core's derived figures, shared with the swim
  row. A monster's are its own (lib's `ownSpeeds`: the land row of its Speed
  table, else the speeds core derives on every actor), never the character
  calculation run on its load.
- **Kept on the record.** `timedStep` grows the member's `elapsed` (rounds, to a
  millionth) and appends the press's working to `timed` (feet, share, speed and
  rounds, or a miss's duration), as it was made, so the header's tooltip lists what
  was used and not what is imported now. `rollStretch` writes both with the step;
  the climb up passes `spend: false` and a jump, a swim and a squeeze never reach it.
- **The clock.** `crossingElapsed` is the slowest member's `elapsed`, counted
  once. `roundsDue` rounds the whole up (`ceil(total - 1e-6)`) and deducts what
  was paid; the paid count only grows. `billCrossing` (one at a time per formation,
  reading the formation fresh) writes `crossing.rounds` by its own path, then sets
  `clock.movedThisTurn`, cancels the turn plan's open entries (`cancelPlanForMove`)
  and calls `advanceRounds` with reason `crossing`. `throwFor` bills after its throw
  and `throwAll` once after its loop. Nothing accrues and nothing is billed while
  `formation.combat?.active` or `clock.paused` (the gates `onPartyTokenMoved` has);
  a fight bills its own rounds (`combat-bridge.mjs` `onCombatRoundChange`).
- **The header.** `view.rounds` is the whole rounds paid, drawn once above the
  rows for obstacle kinds only and for every seat, `Rounds spent`. Its tooltip lists
  each member's working with the longest counted once, a line that the total bills
  rounded up to whole rounds (the figure beside it is fractional), and the pages; blank with the
  Spelunking page reference alone while a press has been timed for no member and no
  rate is imported for any.

### The climber's pace

A Climbing holder crossing an obstacle may take a faster pace than the base one
(RR pp. 269-270). It is a pick on the holder's row, the *Pace* select, first
among the row's cells, offering *Normal* and each pace whose size is imported:
*Faster* and *Fastest*, each labelled with its size. The pick is stored on the
member's record, `crossing.members.<actorId>.pace`: the string `faster` or
`fastest`, and no key at the base pace. That key is the one reader's contract:
a later slice that asks whether a member moved at the base pace reads
`row.pace.pick` (`null` is the base pace) or `row.plan.pace`, never the select.

- **Which rows have a pick.** `paceRow` (`crossing-logic.mjs`) answers it from
  `holds` (`holdsClimbing`) and the obstacle as planned (`climb-pace.mjs`
  `PACE_TABLE`): a climb, a crawl and a balancing ledge price a pace, each from
  its own imported pair (`climbPacePenalties`, `crawlPacePenalties`,
  `balancePacePenalties`, `[faster, fastest]`; the importer's half is "The delve's
  printed figures"); a rappel, a jump, a swim and a squeeze price none. A member
  who holds no Climbing has no pick for any seat, whatever the record says, and a
  member whose crossing is over has none drawn. A fixed rope plans a sheer climb
  as the easy one, which reads the same pair.
- **What it does to the throw.** `memberRow` raises the target by the pace's
  size, beside the Judge's modifier, so `plan.target` is the figure rolled and
  `readThrow` is unchanged; `plan.pace` and `plan.paceSize` carry the pick and
  its size for a later reader. The target's tooltip lists the pace as a part with
  its page (`targetTooltip`'s `pace`), on the row and on the throw's card, and
  nothing changes at the base pace.
- **Nothing imported.** With no pair imported the holder's pick offers *Normal*
  alone, disabled, its tooltip the page reference alone; a size that is not a
  positive number is not a size, so a pair with one size offers one pace. A stored
  pick whose size is gone (the pair re-imported without it, a Judge's override
  removed) refuses the throw as an absence for every seat, with no words, rather
  than throwing at the base pace's target; the pick stays listed by its name and
  may be put back to *Normal*.
- **Who may set it.** `setPace` (`crossing.mjs`), a GM client's work, writes the
  pick by its own dotted path, so a throw landing at the same time keeps it (a
  throw's step writes the record's other keys and never `pace`). A player's pick is
  relayed as a crossing request of step `pace` (`requestCrossingPace`, then
  `paceRelay`) for a member they own, checked again on the GM client against the
  closed set of paces, and declared publicly. The refusal classes are the
  row's: a member who is down, left behind, detached or stalled stops a player and
  warns a Judge, whose pick is written; a seat that does not own the member, a
  member with no pick, a pace outside the set, a pace with no size and a crossing
  that is over stop every seat. A bystander's seat is drawn the pick
  disabled. The pick is not on `api.formation`.
- **Not the party roster's pace.** `party-roster.mjs`'s `pace` answers a member's
  travel speed under a load, `{rank, speed}`, for the treasure grab's planner; it
  shares a word with this and nothing else, so the two are never read for each
  other.

## Dividing the rewards

Source: `rewards-app.mjs` (the window), `rewards-view.mjs` (its figures, pure),
`xp-app.mjs` (the Experience section's view and award), `xp-shares.mjs`
(`shareFor`), `lib/share-out.mjs` (the plan) and `lib/money.mjs`
(`transferCoin`). Opened by the star among the party sheet's quick tools
(`dealXp`), for the Judge and for a seat that owns every member
(`ownsEveryMember`; DECISIONS 2026-11-25), one window per party. Its Treasure
half is DECISIONS 2026-11-28.

**Two sections, two presses.** *Experience* is Deal XP as it was: the typed total,
each member's share, adjustment and gain, who takes none and why, and the
Deal experience press, which credits through `awardXp` and posts the card to the
Judges and the seat that dealt. *Treasure* divides the party's open treasure pot
(the `treasure-finds` contract, docs/lib/API.md; formation never imports
treasure) and ends in the Divide treasure press, pinned in a sticky footer under
the scrolling body. Neither press asks for a confirmation and neither has to come
first. What a section computes shows before its press, and every typed figure is
held on the window, never in the page.

**The pot.** The select offers the open pots the seat holds LIMITED on that answer
to this party; the party's own is chosen at first, and *None* divides the hand
entries alone. A pot that answers to another party is not offered, since the
relay divides among a pot's own party. Lots are the pot's turned, found cards no
earlier division counted, each with a worth field prefilled from the pot (its
tooltip names the source: stated, mask, apparent, arms or cost, and a blank worth
carries the page reference alone) and a holder: a card a member took names its
taker and a Count box, on; an unclaimed coin stack pours by share unless sent whole
to a member or left; any other unclaimed card stays in the pot unless sent whole to
a member. A card held by someone who is no member, or by a member left out, is
listed and not counted. Face-down cards are a count, never lots. A typed worth
replaces the lot's own for this division, a cleared one falls back to it, and a
coin stack's worth is its coins whatever is typed.

**The members.** One row for each member who takes or may take a share: Share
(prefilled by `shareFor(actor, {kind: "treasure"})`: a player character one full
share, a henchman's record share else the imported one, RR ch. 4, and blank where
neither exists), Owed, Holds (what the member took plus what is handed over whole),
Also holds (a hand entry in gp, for value held outside the pot), Gets from the pot
(coin poured) and Pays / receives (the settlements). Holds, also holds, gets and
the settlement square to Owed unless coin was left over. A typed share is for this
division only and is never written to the record; typed zero leaves the member out,
a cleared field is no share. Mercenaries, NPCs and non-persons are listed as left
out. The fallen count. Each figure's tooltip names its parts.

**The preview is the relay's plan.** The window plans with the shared
`planShareOut` from the same figures the Judge's client will read, mirroring
`treasure/divide-logic.mjs` `planDivision`: a share of zero drops the member from
the plan, a blank share is no share, a pick of someone outside the plan leaves the
lot in the pot. It cannot know a member whose sheet lists no goods (the relay
plans that member with no share and says so in its answer). A lot with no pick is
shown as the plan treats it: coin poured, anything else left in the pot; the
window assigns no whole item on its own.

**Divide.** With a pot chosen and counted lots, the press calls the contract's
`divide(potId, input)`, whose `input` carries every share the window shows (a
left-out member's as zero, a blank one not at all), the typed worths in copper,
the picks, the counts cleared and the hand entries in copper. The Judge's client
pours the pot's coin and hands over the cards, each a Take; the answer's
settlements are then paid on the pressing seat, one at a time, with
`transferCoin({from, to, gp, judge: game.user.isGM})`. A payment that cannot make
change is tried again for the coin that is there (`upTo`) and the shortfall is
listed owed; a payment out of reach for a player, or short of coin, is listed
owed as "A owes B n gp" and stays on the window until the next press. A Judge's
payment is carried past reach by the money API's own override, which says so.
With no pot chosen, or no counted lots, nothing calls `divide`: the hand entries
alone settle between the members. A pressing seat that is not the Judge's, with a
pot chosen, counted lots and no Judge connected, has Divide disabled with its
reason shown beside it. After a press one card is whispered to the Judges and the
members' owners: what each got from the pot, the settlements paid, what is still
owed and what was not divided. A press resets the typed figures except the
chosen pot; a counted card is marked divided, so a second press moves nothing.

**The Not divided list** carries rounding left over, coin smaller than any
balance, lots with no worth, lots left in the pot, cards held by non-members,
members with no share, the left-out and the face-down count. A claim that failed
names the refusal.

**The party overview's own Deal XP button** is hidden while `ownXpDealing` is on:
the hook is `renderApplicationV2`, filtered by the window's declared
`party-overview-app` class, since core's bundle minifies the class name and a
`render<ClassName>` hook is never raised.

## Deliberate non-features

- Combat rounds are not auto-counted toward rest (10 rounds = 1 turn); the GM uses the manual Turn button after fights.
- ~~No socket layer: players never mutate formation state directly~~ — superseded: socketlib relays player declarations (see *The player surface*); token drags are still processed by the GM client's hook.
- Waypointed drags are measured start→end, not along their waypoints. In a city that end-to-end line is then measured along the road network, so a drag that follows a drawn street is priced by the street; elsewhere it stays the straight line.
- The wandering-monster *tables* (which monster appears) are the Judge's: the throw draws from whichever table a zone or the formation names, and the module ships none.

## Ideas for later

Superseded by [ROADMAP.md](ROADMAP.md), which tracks the full rules gap analysis and
the phased mapping plan ([FOG.md](FOG.md)). Combat-round counting
is built (on combat end, 10 rounds = 1 turn with carry).
