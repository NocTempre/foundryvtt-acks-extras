# Henchmen — live-test recipe

Format per docs-doctrine: fixtures → steps → observable → teardown. Server and
driver mechanics are `C:\Proj\acks-rules\TEST_ENVIRONMENT.md`.

The walk that drives this recipe is `tools/live/henchmen.mjs`, in two stages,
both run in order unless `STAGE=1` or `STAGE=2` narrows the run (which the
runner records as partial; `tools/live/README.md` is the contract). Its header names the steps it covers;
a step it does not name is walked by hand.

## Fixtures

- A disposable `character` actor as the employer.
- A disposable `acks-extras.location` actor with a market added — recruitment,
  postings and candidates all hang off the market subtree.
- A second disposable `character` or `monster` to hire.
- For a group hire, a troop row written straight into
  `system.market.candidates` — a posting's weekly roll decides what arrives,
  and the step needs a troop on the market now: `kind: "mercenary"`, a
  `troopType`, `status: "available"`, a `quantity` above 1, and a `level`,
  `classKey`, `hitDice` line and `attributes` a new character does not carry
  (a 1d6 die, a level above 1), so a stat block the create path emptied cannot
  pass for the candidate's.
- The walk's, kept and found again by marker (`flags.world.fixture`), and
  built carrying it where none stands. Stage 1: the hall `henchmen/hall`;
  employers `henchmen/employer-a`, `-b` and `-c`; hirelings
  `henchmen/hireling-a`, `-b` and `-beast`; the monsters `henchmen/beast`,
  `henchmen/beast-employer` and `henchmen/beast-hireling`; the service pair
  `henchmen/service-employer` and `henchmen/service-hireling`; the doubter
  `henchmen/doubter`; the novices `henchmen/novice-unread` and
  `henchmen/novice-read`. Stage 2: the halls `henchmen/muster-hall` and
  `henchmen/exchange-town`; `henchmen/captain` and `henchmen/factor`, owned
  by a player who is not the Player seat; and the Player seat's
  `henchmen/paymaster` and `henchmen/second`. The GM's posting dialog offers
  player characters only, and step 13's Player seat must own neither
  employer. Step 17: `henchmen/blocked-classes-place` and
  `henchmen/blocked-classes-employer`, built as that step says.
- **Bring each kept actor to its creation shape at the stage's start,
  before any step reads a roster:** delete its embedded items and effects,
  write its `flags.acks-extras` scope as the data's, its system as the
  creation data over the type's defaults
  (`new Actor.implementation(data).toObject()`), and its name and ownership
  as the data's (`{diff: false, recursive: false}` for the ownership). A
  hall also takes what a place's create hook gives a new one, which the data
  alone does not hold: the table as OWNER where the data names no default;
  without it the player seat cannot open the hall's sheet. A hall holds
  goods because the walk's data says so: the create hook gives a place no
  storage flag, so the walk writes it into every place it keeps. A kept
  hireling still names the
  employer it was linked to, and both core's `addHenchman` and the roster
  read go by that. The write clears `retainer.managerid` in the same update
  that resets the level, so the level-gain watcher, which acts only on a
  managed hireling, takes no gain from it. Then add each market again over
  its hall. The novices take their level at step 16, once the rungs are read.
- The hires and the chat cards are create paths. Each is marked in a numbered
  series as its ids are read back — B's hire `henchmen/hire-b-<n>`, the
  company and its prototype `henchmen/company-<n>`, the porters
  `henchmen/porter-<n>` (each once: the roster read names every porter hired
  so far), and each site's cards `henchmen/card-<site>-<n>` — and a stage
  retires the last run's series, from `-1` until one is not standing, before
  it builds anything: a kept hire still answers to its employer.

## Core drive mechanics (non-obvious, learned live)

- **Each entry point takes a different first argument. Guessing costs a
  throw.**
  - `openRosterApp(actor)` — the employer.
  - `openPostingDialog(actor)` — the employer.
  - `openThrowDialog(throwId, context)` — a **throw id string**, not an actor.
    Passing an actor throws `getThrowDef: no throw "[object Object]"`.
  - `openRecruitDialog(location, candidateId, employer)` — a location plus an
    id from `location.system.market.candidates`, so a posting must have
    produced a candidate first.
  - `openFollowersDialog(actor)` — the employer, and it is double-gated (see
    below).
- **The throw ids come from imported ruledata**, not from a constant here:
  `acksExtras.lib.tables.getDoc("throws")` lists them. As shipped they include
  `reactionToHiring`, `irrefusableOffer`, `hirelingLoyalty`,
  `hirelingObedience`, `liberationLoyalty`.
- **Followers are gated twice.** Without the arrival level and the four
  followers tables imported the dialog does nothing and shows no message; with
  them present a Player is refused below the imported arrival level, or with no
  stronghold, with a notification; a Judge gets the same notification and the
  prompt opens.
  The Rules tables import lifts the first gate (step 31); a silent no-op with
  every table present means the level gate broke.
- Level ladders inside the followers and availability paths are read with
  `lib/tables.mjs`'s `bracketRow`, which returns null off the end of a table
  rather than clamping.
- **A market's rarity overrides and the standing shift are walked from
  `docs/factions/TESTING.md`** (steps 10 and 11). The pool roller is
  importable in page context for a throw with chosen dice:
  `rollMonthlyPool(spec, marketClass, rollDice, rand, variant, overrides)`
  from `scripts/henchmen/rules/availability.mjs`, where `overrides` is the
  location's `system.market.rarityOverrides` read as plain rows, and the
  result's `rarity` says which tier was rolled on.
- **A dangling hireling reference is seeded, not made by deleting a hire.**
  Deleting a hireling runs the `deleteActor` prune on the active GM's client
  and leaves nothing to repair. Write an id no actor holds straight onto the
  employer — `employer.update({"system.henchmenList": ["zzDanglingId0001"]})`
  — and scope the repair to the fixture:
  `acksExtras.henchmen.repair.repairWorld({actors: [employer]})`. The bare
  call sweeps every actor in the shared world.
- **A hireling is linked by hand through core's own call.**
  `employer.addHenchman(hirelingId)` opens a confirm titled "Assign … as a
  Hireling of … ?" and waits on it; answer it, then set
  `system.retainer.enabled` and a `system.retainer.wage` on the hireling and
  call `enrollNewcomers(employer)`, which starts the wage clock. A wage set on
  the fixture keeps the step off the imported wage table.
- **A month is made due on the record, never on the clock.** The world's
  time is shared. Write the hireling's
  `flags.acks-extras.record.terms.lastPaidTime` to `now() - secondsPerMonth()
  - 60`, both read from `scripts/henchmen/time.mjs`, and a unit's
  `flags.acks-extras.groupPay.lastPaidTime` the same way.
- **The two Pay wages controls are different elements.** On this module's
  sheet it is the chip `[data-action="payWages"]` in the Followers tab's rule,
  beside `.acks-extras-frame__rule-note`. On the system's sheet
  (opened as docs/lib/TESTING.md, "Coin", describes) it is
  `.tab[data-tab="hirelings"] [data-action="payWages"]`.
- **A payday's hook fires on the seat that ran it.** Listen for
  `acksExtras.henchmen.HOOKS.WAGES_PAID` on both seats: a payday the Player
  seat hands over reports on the GM's.
- **What a seat was told is read off the notification.** Wrap
  `ui.notifications.info` and `.warn` for the length of the step. A seat that
  has just joined also raises the book loader's own toasts ("Reading …",
  "acks-extras | … open") for a minute or more; leave them out of the count.
- **A payroll entry out of the employer's reach is written by hand.** No hire
  makes one: `assignMonsterEmployer` takes a monster hired away off the first
  employer's `monsterHenchmenList`, and `coinReach` counts a hireling whose
  `retainer.managerid` names the payer as within reach. Hire the monster for a
  second employer (`hireMonster(monster, second)`), then add its id back to
  the first employer's `flags.acks-extras.monsterHenchmenList` with an update
  of that flag alone: its `managerid` names the second, and with no scene
  holding the first employer and the monster
  `lib.money.coinReach(first, monster)` answers `notTogether`. Hire while both
  employers are the GM's and give the Player the employer afterwards: a hire
  raises the monster's ownership to the employer's owners, and a seat that
  owns the hireling runs the payday itself.
- **A hire posts chat cards it does not return.** Wrap `ChatMessage.create`
  on the seat for the length of the call and `api.track` the ids it made.
- **What a handed-over payday answered is read on both seats.** The module's
  socket is `socketlib.modules.get("acks-extras")`: wrap the
  `henchmenPayWages` entry of its `functions` on the GM's seat for what that
  seat answered, and its `executeAsGM` on the asking seat for what arrived.
- **New Posting is disabled for a seat that does not own the place**, so the
  posting dialog is driven from a seat that does. Its employer select is
  `[name="employerId"]` and takes an actor id.

## Steps

1. `openRosterApp(employer)`.
   *Observable:* `RosterApp` renders on the lib frame: the band sits in the
   window header naming the employer, the limit rule reads the employer's real
   henchman count against the CHA limit with a thin bar under it, the wage
   rule reads the month's cost, and the four filter pills carry the bucket
   counts. Press a filter: the rows narrow and the pill goes `is-on`. Press a
   row's name (`[data-action="toggleRow"]`): `aria-expanded` flips, the row
   gains `is-open` and shows the wage clock, the record, the events and the
   ledger; a second press closes it. Drag a disposable `character` in no
   one's service from the directory onto `[data-roster-drop]`: it is enrolled
   (`enrollHenchman`) and its row appears; drop a hireling already placed and
   the notice refuses it with nothing written. Shrink the window to about
   500 px wide: the body scrolls and no control is clipped. The row's controls
   follow ownership, not the seat's role: on a GM's seat every row draws them;
   on a Player seat owning the employer, a row draws them only for a hireling
   that seat owns, and the loyalty and obedience dice only on a GM's seat
   ("Owner controls from a Player seat" walks it).
1a. The Service tab, on the hire's own sheet. Open the hireling's character
   sheet. *Observable:* the strip holds **Service** between Trade and
   Followers (none on a character out of service), and the band carries the
   in-service chip naming the employer; a click on either reaches the tab.
   Standing reads the loyalty with its parts and the morale, each a roll row
   whose press throws and whose pin stars it for the folded bar; Terms reads
   the wage, the share as a word (or blank, step 22), the clock;
   Employer names the employer and opens them. `recordCalamity(actor, …)`
   with the throw left owing: the warning row leads the panel, the tab reads
   a count of 1, the chip carries the dot, and the GM seat's **Throw now**
   opens the loyalty roll; the Player seat owning the hireling sees the row
   and no button. Toggle a ledger entry's compensation from the GM seat: the
   row strikes through and the loyalty total moves by its delta; the Player
   seat owning the hireling sees the toggle too and presses it to the same
   effect ("Owner controls from a Player seat"). Repeat on a monster serving through
   `system.retainer.managerid`: its Service tab holds the two core fields,
   the manager picker and the same panel under them; a mercenary's Standing
   holds no loyalty row, a hint saying why, and the morale throw alone, and
   its roster row reads a dash for loyalty.
1a-i. A monster served under a second employer, from its own sheet. Hire the
   `henchmen/beast` monster for `henchmen/employer-a` (`hireMonster`). Open
   the monster's sheet on the **Service** tab and press **Serve as
   henchman of…** beside the manager's name, pick `henchmen/employer-b` and
   press **Serve as Henchman**. *Observable:* employer-a's
   `monsterHenchmenList` no longer holds the monster, employer-b's does, the
   monster's `system.retainer.managerid` and the record's `employerUuid` name
   employer-b, and employer-a's and employer-b's rosters (open both) show the
   monster off the first and on the second. Neither employer's core
   `system.henchmenList` holds the monster's id. Press it again for
   employer-b: nothing is written.
1b. The panel's figure tooltips (`tools/live/henchmen.mjs`, stage 1). A fresh
   employer and hireling of this step's own: the employer holds a power that
   carries an Active Effect on `flags.acks-extras.moraleBase` (an invented
   value; `moraleBase` has no typed target, so a typed modifier in the item's
   module effects is never read for it), and the hireling's record
   states no share. Read each `.acks-extras-service .acks-extras-frame__row-value`
   against what `buildServicePanel` builds, then hover the loyalty figure: the
   capture driver has no pointer channel, so the walk hit-tests the figure's
   centre with `elementFromPoint` and dispatches `pointerenter` on it, which
   core's handler takes as a pointer's. *Observable:* every value span in
   Standing, Terms, Employer and Recorded rolls carries a `data-tooltip-text`
   the view built, and the hover shows it in core's tooltip; the loyalty
   tooltip lists start, permanents, Charisma and powers and names its page,
   and its parts sum to the figure or say where the range held it; the
   morale line and tooltip
   carry the effect's value as the employer's powers, and the morale figure
   equals the `moraleScore` the GM's **Obedience** dialog opens with; the
   Obedience row reads that same morale figure, not loyalty; the wage tooltip
   says *agreed at hire* with `terms.wageGp` set, *set by hand* with only the
   sheet's wage, and the wage table's level and page with neither (the page
   is what lib `citeOf("wages", "henchmanWageByLevel")` answers, or *no page
   recorded*), and with no table imported *not agreed and not set on the
   sheet*; the share tooltip says
   the default is the module's.
1c. The score range is the system's. In the console, on any seat,
   `const b = await import("/modules/acks-extras/scripts/lib/score-bounds.mjs")`,
   then `b.moraleBounds("character")`, `b.moraleBounds("monster")` and
   `b.loyaltyBounds("character")`. *Observable:* each answers finite `min`
   and `max` (a null side means core's field is not where the read looks, and
   every clamp is then open), and the monster's morale `min` differs from the
   character's. Then give the 1a monster hireling a morale power that pushes
   it below the character floor: its Service tab morale stops at the
   monster's own floor, not the character's. On a group actor's sheet, a unit
   whose leader modifiers overshoot reads its command morale at the
   character's range.
2. `openThrowDialog("hirelingLoyalty", {actor: employer})`, then press its own
   **Roll** button.
   *Observable:* the dialog itemises base throw, loyalty score, level
   difference and the Judge's adjustment before rolling; the chat card names
   the band the result landed in and what it means in play.
3. `openPostingDialog(employer)` and post a notice at the location.
   *Observable:* `location.system.market.postings` gains the notice; advancing
   the market a week produces candidates in `market.candidates`.
3a. The employer-level cap on a leveled search. Where the world's `wages`
   holds no `employerLevelCap`, read `TABLE_RECIPES.wages.tables.employerLevelCap`
   off the connected book as step 4a reads the limit's base, and register it
   at priority 30 in this client only. The dialog's **Level** options stop
   below most rungs' caps, so drive the cap by **Presented level**: on the
   posting dialog, with a disposable employer, present a level whose rung
   allows less than the highest option and submit a **henchman** search at
   the cap and one above it, then the above-cap search again with **Domain
   ruler** ticked. Then present the open rung's floor plus one and submit the
   highest option.
   *Observable:* the search at the cap lands in `market.postings`; the one
   above it does not, and the dialog's error names the cap; the ruler's search
   and the open rung's land. With the table unregistered,
   `maxHenchmanLevel(level)` is null and the above-cap search lands; take the
   ruler's search down first, since a second active search of one segment for
   one employer is refused as a duplicate, which reads as the cap refusing.
3b. The market's henchman levels, with the `availability` tables imported and
   a month rolled at the location (step 3 rolls one).
   *Observable:* the posting dialog's **Level** options for a **henchman**
   search, the location's `market.marketRolls` henchman segments and
   `postingSegments("henchman:*")` each name exactly the levels of the
   world's `availability.henchmanAvailability` rows. Compare in page and
   report the match, never the levels.
4. `openRecruitDialog(location, candidateId)` for one of those candidates and
   hire them.
   *Observable:* the candidate's status leaves `available`, and the hire
   appears on the employer's roster.
4a. The henchman limit on a special hire. The limit needs its base: where
   `rules/wages.mjs > henchmanLimitBase()` is null, read
   `TABLE_RECIPES.wages.tables.henchmanLimit` off the connected book
   (`locatePageNumber`, `pageItems`, `extractTable`) and register the result
   as `wages` at priority 30 in this client only; unregister it at teardown.
   Bring a disposable employer to its
   limit without enrolling a crowd: write its `flags.acks-extras.retainBonus`
   to `1 - adapter.getRetainMax(employer)` and link one henchman. Register a
   plain `character` with `addSpecialHire(location, actor)` and call
   `hireExistingActor(location, entry.id, employer)`, once per mode of
   `enforceHenchmanLimit`. The setting is the shared world's: on a world other
   sessions use, stub `game.settings.get` for that one key on your own client
   and restore it in a `finally`, rather than writing it. Make a fresh
   candidate for each mode, and one more whose sheet says `specialist`.
   *Observable:* under `block` the call answers `{error: "limit"}` after
   saying the limit is reached. The entry stays `available`, and the roster
   and the actor's `retainer` are untouched. Under `warn` it says the same and
   hires. Under `off` it hires and says nothing. The specialist hires under
   `block` without a word: it takes no slot.
4b. What an offer is priced on, with the `wages` tables imported. Write three
   candidates straight into `system.market.candidates` with no `wageGp`: kind
   `henchman` at level 1, kind `mercenary`, kind `specialist`. Register two
   special hires: a `character` whose sheet says `specialist` with no wage,
   and a plain one at level 1. Open `openRecruitDialog` /
   `openRecruitSpecial` on each for a disposable employer, and read the open
   page's signing-bonus choices: `await app._prepareContext({})` on the
   influence-hosted page, or the throw dialog's `signingBonus` select.
   *Observable:* the two henchmen offer the bonus tiers priced on the
   ladder's 1st-level wage. Both specialists and the mercenary offer only "no
   bonus", and on the throw dialog the line says no wage is set. Close each
   page without rolling.
4c. A wage printed per a unit, and an old mercenary group. (i) Write a
   `specialist` candidate straight into `system.market.candidates` with a
   `wageGp` and `wageUnit: "day"`, then `hire` it for a disposable employer;
   repeat with `"week"`, `"month"` and an unconvertible unit. *Observable:* the
   record's `terms.wageGp` and the sheet's wage are the day figure times the
   month's days, the week figure times its weeks, the figure itself, and blank;
   the hire message says gp/month with the converted figure. (ii) Hire a
   mercenary group from a market whose `compositeVariant` is `longbow`, then
   clear `template.wageType` from its stack (`group.update` on `system.stacks`).
   Open the repair tool: *Mercenary groups billed no wage* lists the group;
   fix it. *Observable:* the stack holds the longbow wage type and payroll
   bills the group. Repeat with the group's `unit.locationUuid` set to an id no
   actor holds: the finding is listed and cannot be ticked.
5. Wages: `payWagesFor(employer)` with a purse worth less than the wages due,
   then `payWagesFor(employer, {markMissed: true})`, then with enough, then
   with enough in coin that cannot make the wage exactly.
   *Observable:* a purse worth too little warns, moves nothing and books
   nothing: no payday, no arrears, no calamity. Marking the month missed books
   the whole wage as arrears with a calamity on the hireling's record, and
   `forgiveWageDebts` clears both. With enough, the employer's purse is down by
   the wage and the hireling's purse is up by it, on carried coin rows: read
   both with `lib.money.purseGp`, and no row's `system.quantitybank` moved. A
   purse that covers the wage but cannot make it exactly pays the larger part
   it can and books the rest as arrears. The settings list offers no "pay
   wages into the bank".
5a. A paid unit. Take the group step 10 hires (its
   `system.unit.employerUuid` is the employer's uuid), with no scene holding
   both actors, set `flags.acks-extras.groupPay.lastPaidTime` a month back
   and run `payWagesFor(employer)`.
   *Observable:* the employer's purse is down by the unit's wage, the group
   actor's coin is up by it, and the flag's `lastPaidTime` moved. The group's
   sheet lists that coin under **Purse**. No "not together" warning: the
   unit's employer link is the reach. A refused transfer is walked in 5e.
5b. The controls, as GM. With a month due and coin that cannot make the wage
   exactly, open the employer's sheet on its Followers tab and press **Pay
   wages**. With nothing due, call `employer.payWages()`. With a month due
   again and enough coin, open the system's sheet on its Hirelings tab and
   press its Pay Wages button; then once more with too little coin.
   *Observable:* before the press the Followers line reads the wages due and
   the chip is drawn; `wageBill(employer)` answers the same `due`. The press
   moves what the coin can make onto the hireling, books the rest on the
   record, logs the payment as part-paid, fires `wagesPaid` with what moved
   and what was booked, and tells the seat both figures. The line then reads
   the monthly cost and the chip is gone. With nothing due the seat is told
   so and no coin moves. The system sheet's button moves the wage from the
   employer onto the hireling and records the payday; with too little coin it
   warns, moves nothing and leaves the month due. No chat card is posted by
   any of the four.
5b-i. The days to the next payday, from the Player seat owning both. Leave
   the wage clock where a hire puts it, then set
   `flags.acks-extras.record.terms.lastPaidTime` on the hireling so that
   three days less an hour remain of its month (`now() - secondsPerMonth() +
   3 * 86400 - 3600`, both from `scripts/henchmen/time.mjs`), then one hour,
   then a day and a second, re-opening the Followers tab after each. With
   nothing due press the system sheet's Pay Wages button. Then take the
   hireling's ownership from the seat and press it again. For an employer
   with nobody on the payroll call `employer.payWages()`.
   *Observable:* the line reads the monthly cost and `next due in N day(s)`:
   the world's `daysPerMonth` for a hireling just hired or just paid, then 3,
   1 and 2, a part day counting as a whole one; `wageBill(employer).nextDue`
   is the clock plus one month. Each press with nothing due tells the seat
   that pressed the same days and moves no coin, whether that seat ran the
   payday or handed it over. With nobody on the payroll the notice names no
   days and the tab draws no wage line. A paid unit's clock
   (`flags.acks-extras.groupPay.lastPaidTime` on the group actor) counts the
   same way: alone on the payroll it sets the days, beside a hireling the
   nearer of the two does, and with the unit's month due the line reads the
   wages due beside the chip. Read the line as
   `[data-tab="followers"] .acks-extras-frame__rule-note`: other
   tabs draw rule notes of their own, and the sheet's first is not this one.
5b-ii. The line under a clock that moves. The world's clock is shared, so
   move the seat's own reading of it: with five days left on the wage clock
   and the sheet open on Followers, shadow `game.time.worldTime` on that
   seat's page with a getter a minute ahead
   (`Object.defineProperty(game.time, "worldTime", {configurable: true, get,
   set() {}})`) and call
   `Hooks.callAll("updateWorldTime", game.time.worldTime, 60)`; repeat two
   days ahead, then past the month; `delete game.time.worldTime` and call it
   once more. Count the sheet's renders with a `renderApplicationV2` hook and
   ask for none yourself. The property is the prototype's, so the instance
   has no descriptor of its own to save: one read after the first shadow is
   the shadow, and putting it back leaves the seat's clock ahead.
   *Observable:* a minute ahead renders nothing and the line reads 5 days;
   two days ahead renders once and reads 3; past the month it reads the wages
   due and draws the chip; with the shadow gone it reads 5 again. A real
   advance of the clock is not walked: it would bill every employer in a
   shared world.
5c. The controls, from the Player seat. The seat owns the employer and not
   the hireling, and a month is due. Press **Pay wages** on the Followers
   tab. As GM make a month due again, close the GM seat's page, and press it
   again. Bring the GM back, give the seat ownership of the hireling, make a
   month due and press it a third time.
   *Observable:* the first press pays: the wage leaves the store the
   employer's order names first and lands on the hireling, the record's
   payday moved, the Player's seat is told what was paid, and the hook fired
   on the GM's seat and not the Player's. With no GM connected the seat is
   warned that one must be, nothing moved and the month is still due. With
   every document owned the payday runs on the Player's seat and its hook
   fires there.
5d. A fee paid where the hire is made, as GM. The employer keeps coin at the
   market (`storage.depositCoin`) and carries none a payment may draw on.
   On the market's Recruitment tab press **New Posting**, choose the employer
   and post.
   *Observable:* the fee leaves the row the market keeps for the employer and
   joins the market's own coin; coin the employer keeps at any other place,
   and coin behind a lock on their person, is as it was. The posting is in
   `system.market.postings`. A signing bonus states the same reach
   (`within: location` in `engine/hire.mjs`) and is not walked here.
5e. A payday refused whole. As GM write a monster onto the employer's payroll
   out of its reach (above), set a wage on its record and make a month
   due; the Player seat owns the employer and not the monster. From the
   Player seat press **Pay wages** on the Followers tab, then the system
   sheet's Pay Wages button. As GM press the Followers control. Give the seat
   ownership of the monster and press it from the Player seat again. Repeat
   the first press for an employer with two such monsters, and for one with
   one such monster beside a monster hired once.
   *Observable:* each press the Player hands over answers `{status:
   "refused", reason: "notTogether", payees: [the monster's id]}`. The
   Player's seat is told once that the wages were not paid, in a warning
   naming the employer and the monster, and the GM's seat hears the
   transfer's own warning. No coin moves, the month is still due and no hook
   fires on either seat. The GM's own press is told once, by the transfer,
   and the Player's seat hears nothing of it. With the monster owned the
   payday runs on the Player's seat: one warning, the transfer's, and nothing
   is handed over. With two such monsters the one notification names both and
   the GM's seat hears two warnings. With one in reach beside one that is
   not, the Player's seat is told what was paid, the hook fires on the GM's
   seat, and the refusal is heard there alone.
5f. Hirelings enrolled by hand, by kind. Link three `character` actors to a
   disposable employer as above, `system.retainer.category` `mercenary`
   (wage 6), `specialist` (no wage) and `henchman` (no wage, level 1), and run
   `enrollNewcomers(employer)`. Read `wageBill(employer, now() +
   secondsPerMonth() + 60)`.
   *Observable:* `monthly` is the mercenary's 6 plus the henchman's ladder
   wage for 1st level, and `count` is 2. The wageless specialist is not
   billed and adds nothing to `nextDue`.
5g. The Judge's wages-due reminder (`tools/live/henchmen.mjs`, stage 1, on
   employer A once its hireling is linked). Assert the shape first: write
   the hireling's `terms.lastPaidTime` a month and a minute back, unset A's
   `flags.acks-extras.wageRemindedThrough`, and read that `wageReminders` is
   on, `wageBill(A).count` is 1 and the GM seat leads its election (lib
   `automation-client.mjs` `isLeadClient`; the reminder is posted only where
   the time hook runs). Then `game.time.advance(1)` twice, back to back.
   *Observable:* this client creates one card speaking as A, marked
   `henchmen/card-wages-due-1`, and A's mark is the hireling's
   `lastPaidTime` plus a month. Other kept employers' reminders made in the
   same ticks are left alone.
6. Loyalty and obedience: `openLoyaltyRoll` / `openObedienceRoll` on a hired
   henchman, and `recordCalamity`. Then write
   `flags.acks-extras.record.terms.claimedEmployerLevel` to the employer's
   level + 2 on a henchman and on a mercenary, and open `openLoyaltyRoll` on
   each.
   *Observable:* each posts its card, and the henchman's stored loyalty moves
   by the amount the card reported. The henchman's roll carries a level
   difference of 2, and the mercenary's carries 0. The obedience page itself,
   and a group's **Roll Morale**, are walked from `docs/influence/TESTING.md`
   (The morale pages).
7. Followers: walked in step 31.
8. Dangling-reference repair: seed a dangling id on the employer (above), call
   `employer.getTotalWages()`, render the employer's sheet, then run the scoped
   `repairWorld`.
   *Observable:* `getTotalWages` returns without throwing and the console warns
   once, naming the API call; the sheet renders; the repair reports the
   employer (`describeRepair` → "1 henchman") and `system.henchmenList` no
   longer holds the id. The setting's hint in Configure Settings names the
   same call.
9. Hosteller occupants, with the `people` tables imported. Read the street
   band of the `hosteller` row from
   `getDoc("people").tables.occupationTypes.rows` (`bands.generalStreet`),
   then call `generateOccupation(rand, "human")` from
   `scripts/henchmen/rules/identity.mjs` with a `rand` that returns
   `(band.min - 0.5) / 100` first and `0.5` after.
   *Observable:* `occupationSubTables.categories.hosteller.rows` covers 1–100
   with no gap, and the draw returns category `hosteller` with the occupation
   of the row whose band holds 51 — not the bare word "Hosteller", which is
   what a world without that sub-table returns.
10. Hire as a group: on the location's **Mercenaries** tab press **Hire as
    Group**, choose the employer (a GM seat with no assigned character is
    asked which), take part of the troop row and press **Hire the unit**.
    *Observable:* a group actor named for the employer holds one stack of that
    count. The troop row keeps its id and the heads not taken, still
    `available`, and a new row of the count taken reads `hired`. The stack's
    `template.snapshot` and the prototype actor its `template.uuid` names carry
    the candidate's level, class, hit die (read from the `hitDice` line) and
    scores, and the prototype holds no items. The group's unit block
    (category, employer, location, command level) and `isNew` are on the
    document at its `createActor` hook: a one-shot observer on that hook,
    never a delete list, reads `_source.system.unit` the moment the group
    exists. Track the group and the prototype from those two reads; the
    dialog reports counts, not ids.
11. Re-pointing a unit's stack at an edited troop, built on purpose: a disposable
    `acks-extras.group`, a troop actor made with
    `Actor.implementation.create` (a character with `system` defaults, flagged
    `isNew` and carrying the equipment pack's coin rows), and `acksExtras.lib.groups.addStack(group, troop, {count})`.
    Edit the troop's level, class and hit die, open the group's sheet, and drop
    the troop onto its stack row (`[data-stack-key]`) — a `DragEvent("drop")`
    carrying a `DataTransfer` of `{type: "Actor", uuid}` reaches the sheet's own
    drop handler.
    *Observable:* the "Re-pointed the stack" notice; the stack's snapshot
    carries the edits, and its key and headcount are unchanged.
12. An offer to part of a bulk row, head by head. Write a specialist row
    straight into `system.market.candidates`: `kind: "specialist"`, a
    `specialistType`, a `segment` of `specialist:<type>`, `status:
    "available"`, a `quantity` of 20, a `wageGp`. Give the employer coin. As the
    Player seat, press the row's Hire button on the location sheet, enter 6 in
    the **Offer to how many?** prompt, and roll the hiring page with a signing
    bonus chosen.
    *Observable:* the page's subject reads the row's name ×6; one chat card
    shows five further hiring rolls and a tally whose counts sum to 6. The
    row keeps its id at quantity 14; each outcome that occurred is a row of
    its own carrying that many heads; a refusal or try-again row carries a
    refusal naming the employer, a slander row reads `slandered`, and the
    location's `slander` gains one entry per slandering head. The accepting
    heads are ONE new actor whose `system.retainer.quantity` is the accept
    count, an élan group a second actor whose start is the élan figure higher
    (where the start and the élan figure are imported), and the
    employer paid the bonus once per head hired. Rig the dice
    (`CONFIG.Dice.randomUniform`, read from the top) to force a mix the first
    time it lands all one way. Track every hired actor from the roster.
    Then offer all 14 of the remainder: afterwards no row carries the old id.
13. A posting with a mercantile network. Give the employer an `ability` item
    named Mercantile Network whose `flags.acks-extras.extras.effects` holds
    one typed modifier: `target: "marketClass"`, a `condition`, and an
    invented step of 2 (`{kind: "flat", flat: 2}`), so the walk proves the
    value is read and not assumed. Set the location's `marketClassOverride`
    to 5, and put the market on the employer's Judge's list
    (docs/markets/TESTING.md, the known-market walk). Open the posting dialog
    from the owning seat and pick the employer.
    *Observable:* the **Search with the mercantile network** row shows, ticked,
    with a "Counted here" note; picking an employer without the power hides
    it. Post a general henchman search with it ticked.
    *Observable:* `system.market.networkRolls` holds one row per henchman
    level for the employer at the market's `monthAnchorTime`, each with
    `marketClass` 3. Every candidate the post added carries `networkFor` set to
    the employer. The posting's `totalAvailable` is the town's henchman total
    plus, per level, the network roll's excess over the town's. The fee card's
    formula is the class-3 fee. From a Player seat owning only a second
    character, none of the `networkFor` rows show on the sheet, and
    `openRecruitDialog(location, id, second)` warns "Only the character whose
    mercantile network…" before any roll. Close the posting and post again:
    no new `networkRolls` row and no new candidate. Post a mercenary search
    with the box unticked: no network roll, and the fee is the class-5 fee.
14. Powers valued from the page, and powers held by name only.
    - **Build the powers fresh.** `importAbility` hands back a copy the
      world's shared cookbook shelf already holds, built by whatever version
      made it, and that copy is not yours to refresh or delete. With the books
      open on the seat, build each power without a write instead. Import
      `cookbook.mjs` and `executor.mjs` from `/modules/acks-extras/scripts/
      importer/` and, for each id, resolve `cookbookEntry(id)`. Its book is
      `found.cb.book?.id ?? found.entry.book`. Then call
      `executeEntry(cookbookSessionDoc(book), found.cb, cookbookRegisters(),
      id)` and `bindAbility(found.entry, node, id, {ladders})`.
    - **Employer A.** Embed Leadership, Blood of Kings, Command, Diplomacy,
      Beast Friendship and Command of Voice built that way, at level 5.
    - **Employer B.** Hand-made `ability` items named Leadership, Command and
      Diplomacy with no effects, Charisma 3.
    - **A hireling for each.** Create each with `items: []`, which keeps it
      out of the system's new-actor path (no `isNew` flag, no coin rows). Link it through
      `addHenchman`.
    - **A monster.**

    Open the roster for each employer, then `recruitMonster(monster,
    employer)` from `engine/monster.mjs`.
    *Observable:*
    - **Employer A's roster:** the max is the imported base (registered as in
      step 4a) plus A's Charisma modifier plus the two
      `retainBonus` values on the embedded copies'
      `flags.acks-extras.extras.effects`; read the values there, never off
      the page. `employerLoyaltyMods(A).baseLoyaltyBonus` is Blood of Kings'
      `baseLoyalty` value. No `[data-unvalued]` note shows.
    - **A's roster with the base unregistered:** it reads `1 / —`,
      `adapter.retainGap(A)` is `"import"`, and the limit note's tooltip (the
      `.acks-extras-frame__rule-note` on the limit rule) is empty. Register
      the base again.
    - **Employer A's hiring dialog:** Diplomacy (its tone), Beast Friendship
      (`animal`) and Command of Voice (unaudited) are unticked.
    - **Employer B's roster:** with its limit pinned at one through the
      manual flag (its Charisma is the fixture's, its base the book's), it
      reads `1 / 1` and the note names Leadership.
    - **A monster employer's roster:** `count / —`, `retainGap` `"charisma"`,
      tooltip `ACKS-HENCHMEN.roster.limitUnknown`.
    - **Employer B's recruit:** the limit warning names Leadership, and its
      dialog shows Diplomacy locked at no value with the "No value imported"
      hint.

    Then reach the obedience fallback in this client only. The integration is
    a module namespace and cannot be patched. Swap
    `acksExtras.henchmen.integrations.influence` for `{...ns,
    hostsMoraleModes: () => false}` around `openObedienceRoll(hireling)`, and
    put `ns` back in a `finally`.
    *Observable:* employer A's hireling shows Command unticked at its located
    value. Employer B's hireling shows Command locked at no value. With `ns`
    restored, the same call opens the influence page again.
15. The hosted pages say what the fallback dialogs say, with the `influence`
    document's `hiringOffer` read (docs/influence/TESTING.md, The hiring
    page). Employers A and B from step 14, B also holding a hand-made Command
    of Voice with no effects, and an Active Effect on B's Command of Voice
    item carrying `flags.acks-extras.hiring` at an invented figure; a
    candidate on the location; an Active Effect on employer A carrying
    `flags.acks-extras.loyaltyRoll` at an invented figure.
    - `openRecruitDialog(location, candidateId, B)`, then read the open
      `InfluenceApp`'s `_prepareContext({})`.
      *Observable:* the Powers group holds B's hiring effect at its figure,
      once; no note names Command of Voice, since that effect values it;
      Diplomacy is the page's own typed box with the no-value badge and no
      note beside it. Delete the effect and reopen: the note names Command of
      Voice and the row is gone.
    - `openObedienceRoll(hireling)` for each employer's hireling.
      *Observable:* A's hireling's page offers Command at its located value,
      unticked; B's names Command in a note and adds nothing.
    - `openLoyaltyRoll(hireling)` for A's hireling.
      *Observable:* the loyalty-roll effect is a row on the page.
    - `recruitMonster(monster, A)` with the document read, and again after it
      is removed. A monster created with `system.hp.hd: "2d8"` reads HD 2,
      under A's level. The throw dialog rolls from its form's submit button,
      which carries no `data-action`; the card's band is its
      `flags.acks-extras.outcome`.
      *Observable:* the throw dialog's refusal and slander steppers show the
      page's figure per step and the card names the imported band; with the
      document gone, no dialog opens and nothing is shown.
16. The loyalty page's result column and apparent-level figure, and the
    level-gain morale bonuses, each first unread and then read. Unread is a
    priority-30 layer holding an empty table where the world's import holds
    one; read is the world's own, or the table read off the connected book
    through the shipped recipe (`TABLE_RECIPES.influence.tables.apparentLevel`,
    `TABLE_RECIPES.wages.tables.levelMorale`) into that layer. The result
    column (`influence.hirelingLoyalty`) is read by importing the `influence`
    document, as a Judge does (`cookbookImportTables(["influence"])`), when
    the world holds none; check it arrived. Fixtures: on
    employer A from step 14, a henchman linked through core's confirm whose
    record's `terms.claimedEmployerLevel` is A's level + 2, and two
    `character` actors created one level below the first rung that stands
    (`levelMoraleRungs()` with the table read) with
    `system.retainer.category: "henchman"`, each linked the same way. A level
    gain is `actor.update({"system.details.level": n})`, the update a sheet
    edit makes; the watcher runs on the primary GM's client, so the seat that
    writes the layer must be the active GM.
    - `openLoyaltyRoll(henchman)`, read the `InfluenceApp`'s
      `_prepareContext({})`, and press **Roll** under a dice rig.
      *Observable:* unread, the apparent-level row is a typed field under
      its bare name, and the
      roll names no band (the roll-complete payload's `outcome` is null) with
      no line for the row in the payload's `parts`. Read, the row's value is
      2, its contribution two times the figure, the figure is beside its
      name, the roll names one of the page's bands, and
      the payload's line for the row carries that contribution
      (docs/influence/TESTING.md step 20).
    - The same with the integration swapped (step 14's `ns`).
      *Observable:* the throw dialog's apparent-level stepper reads 2; unread,
      `context.stepValues` holds no figure for it and there is no info line;
      read, the step is the figure and there is no info line.
    - Raise the first actor onto the first rung while unread; read, raise the
      second onto the first rung and then the second, open the roster, and
      raise the first one level more.
      *Observable:* unread, the record gains no morale entry and the card is
      the plain one. Read, each gain adds one
      `morale.permanents` entry at its rung's bonus, reason `levelGain`, its
      note the rung's level, under the plain card, and the roster's ledger
      shows both on the morale track. The first actor's last gain adds no
      entry for the first rung: the rung it crossed while unread is not made
      up.
      Walked by `tools/live/henchmen.mjs` stage 1, section 16.
16a. The loyalty consequences, imported, absent and overridden: the
    permanent change of a Grudging or Fanatic result, the élan figure, and
    the Irrefusable Offer's starts (MM 351, and RR 166's forced-servitude
    start for a feigned acceptance). The tables are the `influence`
    document's `loyaltyChanges` and `irrefusableOffer`, layered as step 16's
    are: read is the world's own import or the recipe
    (`TABLE_RECIPES.influence.tables.loyaltyChanges` / `.irrefusableOffer`)
    read into a priority-30 layer; absent is an empty table at priority 30;
    override is a priority-30 layer holding invented figures, which is also
    what the Ruledata Browser's override writes. Fixtures: step 16's
    henchman (`henchmen/doubter`), and two disposable `monster` actors of
    HD below employer A's level as captives, marked
    `henchmen/captive-<n>` as their ids are read back. The influence-hosted
    Irrefusable page hires through its roll-complete branch (step 24 walks
    that path), so this step drives the starts directly through
    `applyIrrefusableOutcome(monster, employerA, outcome)`, imported from
    `/modules/acks-extras/scripts/henchmen/engine/monster.mjs`, with the
    outcome keys the page's result column names; the loyalty
    changes through `applyLoyaltyOutcome(henchman, {outcome})` from
    `engine/events.mjs`, which both the hosted page and the fallback throw
    call. Every step reads the henchman's `flags.acks-extras.record.loyalty`
    before and after.
    - *Imported.* `applyLoyaltyOutcome` with `grudging`, then `fanatic`; then
      `applyIrrefusableOutcome` with `hesitate` on one captive and `escape`
      on the other.
      *Observable:* each loyalty result adds one `loyalty.permanents` entry
      whose delta is the page's figure (compare in page against the book and
      report the match, never the figure), reason `grudging` / `fanatic`,
      its note naming the page; `loyal` adds none. Each captive enters
      service with `loyalty.start` the page's figure for its result, the
      hired event's note naming its page; the `escape` captive's GM-only
      feigned card is whispered.
    - *Absent.* The same calls with both tables empty.
      *Observable:* each loyalty result adds no entry and shows nothing; each
      captive is not hired (no `monsterHenchmenList` entry, no record flag)
      and shows nothing. Hire a market candidate on **Accept with élan**
      (`deliverHiringOutcome` or the recruit dialog with a rigged roll): it is
      hired and its start carries no élan figure.
    - *Override.* Register invented figures for `grudging`, `elan` and
      `acceptLoyalty`, repeat a `grudging` result, an élan hire and an
      `accept` captive, then lift the layer and repeat the `grudging` result.
      *Observable:* the entries and starts carry the invented figures, the
      ledger and hired notes say a Judge's override set them; after lifting,
      the next entry carries the imported figure and names its page again.
    - The fallback throw: with the integration swapped (step 14's `ns`),
      `recruitMonster(captive, employerA, {captured: true})` with the
      `irrefusableOffer` column absent, then read.
      *Observable:* absent, nothing is shown about the column, the
      opposite-alignment checkbox shows a dash with the page reference alone
      as its tooltip, and the roll names no result and hires nothing. Read, the
      checkbox shows the page's figure with a tooltip naming MM 351 (or the
      override), ticking it adds that figure to the total, and the result
      the edges give hires at its start.
    Teardown: retire `henchmen/captive-<n>` and the élan hire by marker; the
    loyalty entries stay on the kept henchman, which step 16's reset clears.
17. A market's classes never offered, on `henchmen/blocked-classes-place`
    (a location built carrying `system.market: emptyMarket()`, the Player seat
    an observer) and `henchmen/blocked-classes-employer` (a character the
    Player seat owns). At the step's start the place's `blockedClasses`,
    candidates and postings are emptied and its variant is `default`. The
    world must hold the imported class tables; the class a die of 1 draws is
    read from them in page context (`bracketRow` over the distribution's first
    bucket), never written down.
    - Open the place's sheet on its Settings tab, press **Add a class never offered
      here**, and pick that class in the new row's select.
      *Observable:* before the press the block says every class can be
      offered; the press makes one row whose options are exactly
      `offerableClasses()`; the pick is stored in
      `system.market.blockedClasses` and shown in the select.
    - `rollClassFromDistribution` from the served
      `scripts/henchmen/rules/candidates.mjs`, with a die that answers the
      blocked class's numbers and then another row's.
      *Observable:* without the list it takes the blocked class; with it, it
      draws again, both dice, and the second class stands.
    - `createPosting(place, {kind: "henchmanByClass", classKey: "", level: 1},
      null)` from the GM seat, under the dice rig that throws every die a 1,
      first with the list empty and then with the class on it.
      *Observable:* the first candidate placed carries the die's class (the
      rig lands); the second carries `special`, since every draw lands on the
      blocked class.
    - Hire that second candidate for the employer (`acksExtras.henchmen.hire`,
      GM seat; the employer's `henchmenList` emptied at the step's start).
      `api.track` the hireling's uuid from the call's result and every card
      the GM seat posts during it (a `createChatMessage` hook keyed on this
      user, armed only around the call).
      *Observable:* no error; `system.details.class` is empty; the record's
      `rolled.classKey` is `special`, `hpUnrolled` is `judgePick` and no hit
      points are rolled. On the GM seat the hireling's Service tab reads
      "Judge's pick" in Class · level with a named Pick class button, and Hit
      points reads "not rolled" with the Judge's-pick tooltip; pressing the
      button opens the class picker (`acks-classes-assign-<actor id>`),
      closed again unapplied. The Player seat, which owns the hireling, reads
      the same rows with the same named button, and pressing it opens the
      class picker too, closed again unapplied. A hireling with a class bound
      draws no button (the `offersClassPick` cases in `test-service-view`).
    - A player's directed search for the class, as the relay hands it to the
      GM: `createPosting(place, {kind: "henchmanByClass", classKey}, employer,
      {requestUserId: <the Player seat's id>})`. Then `openPostingDialog(place)`
      on the GM and the Player seats.
      *Observable:* `{error: "class-blocked"}` and no posting written; in both
      seats' dialogs the class is listed disabled, its label saying it is never
      offered here.
    - A Player's commissioned search, under a registry layer of the walk's
      own, at a priority no import or override uses and on the GM seat only,
      holding the search modifiers table empty (no commission step): the
      Player seat's dialog filled with the employer, **Henchman by class**, a
      second offerable class with a rarity tier and **Commissioned search**
      ticked, and submitted.
      *Observable:* the Player seat shows no notice (not "submitted", no raw
      key) and no posting is written; the refusal is `tables-missing`, whose
      only content is the missing import. The relay is
      the route the refusal takes: the GM's `createPosting` answers the Player
      seat with `{error}`; the dialog itself checks no step.
    - The place's Demographics block, under a second layer of the walk's own
      on the GM seat holding the `people` document's `cultures` table with two
      invented cultures: the sheet's Settings tab, **Add** pressed.
      *Observable:* one row stored on the first culture and shown in its
      select, whose options are the table's cultures by label in the table's
      order. The layer is lifted and the place's demographics emptied
      afterwards.
    Walked by `tools/live/henchmen-blocked-classes.mjs`.
18. A directed search's steps are checked offline: the level, rank and
    commission steps read from the imported search modifiers, the level
    table's bands and the die a roll on it throws, the refusal where a step is
    not imported, and a stored spec renewing as a commission are
    `tools/test-henchmen.mjs`; the level table's world roll table is
    `tools/test-table-docs.mjs`. The Player seat's relayed
    refusal is step 17's commissioned-search bullet.
19. A search fee the purse refuses, on `henchmen/fee-place` (a location with
    `emptyMarket()`, the Player seat an observer) and `henchmen/fee-employer`
    (a character the Player seat owns). At the step's start write the place's
    market as `emptyMarket()` and delete the employer's `money` items. Count
    the fee cards as the GM seat's messages whose flavor names the place.
    - `createPosting(place, {kind: "henchman", general: true}, employer)` on
      the GM seat. *Observable:* `{error: "fee-refused"}`; no posting, no
      `searchLedger` row, no new card.
    - The same from the Player seat through `executeAsGM("createPosting", …)`,
      the posting dialog's relay. *Observable:* `fee-refused` comes back and
      `ACKS-HENCHMEN.posting.error.fee-refused` localizes; nothing written.
    - `mintCoin(employer, 500)` and post again. *Observable:* active, one fee,
      one ledger row, one card, and the purse down by the card's total.
    - Move the posting's `createdTime` back eight days and
      `processLocation(place, game.time.worldTime)`. *Observable:* still
      active, a second fee, row and card. Delete the coin, move it back seven
      more days and process again. *Observable:* `closed`, no third fee, row
      or card, one `feeRefused` log row; the location sheet's market log reads
      "Search ended: fee unpaid". Mint coin and post again: accepted.
    - A clone of the active posting naming `Actor.QAnoSuchActor00`, and a
      Judge's search with no employer, both moved back eight days and
      processed. *Observable:* the clone `closed`; the Judge's still active
      with a fee for each week.
    Not walked: the map-reach refusal (a place linked to a map, the employer
    off it), which needs a scene pairing no fixture holds yet.
20. A signing bonus the purse refuses, and hit points rolled at hire, on
    `henchmen/bonus-place` (a location with `emptyMarket()`, the Player seat
    an observer) and `henchmen/bonus-employer` (a character the Player seat
    owns). Walked by `tools/live/henchmen-hire-terms.mjs`. The hires are not
    kept: each is tracked by the uuid read back from the call's `actor` (the
    Player's, by the new actor under the employer once the candidate reads
    `hired`), as are the chat cards that speak as the employer or a hire and
    the coin rows the walk mints or changes, and the walk sweeps that list
    alone after unlinking the hires from the employer's roster. A hire an
    interrupted run left behind is found at the next start as an actor
    managed by the employer whose record names the place, and swept with
    the rest. The walk sets `enforceHenchmanLimit` off for its length and
    restores it. At the step's start write the place's market as
    `emptyMarket()` and delete the employer's `money` items. Find an
    imported class whose level rows carry hit dice (`acksExtras.lib` library
    items of type `acks-extras.class` with a `hd` cell on row 2), and write
    four candidates straight into `system.market.candidates`, each
    `kind: "henchman"`, `status: "available"`, a `wageGp`, `privateToUuid`
    the employer's uuid (so the Player's location sheet lists them) and
    `attributes` with a Constitution whose modifier is not zero: one at
    level 2 naming that class's `system.key` as `classKey`; one at level 2
    naming a `classKey` no class carries; one at level 0; and a fourth like
    the first for the Player's hire.
    - `acksExtras.henchmen.hire(place, <first id>, employer, {signingBonusGp:
      40})` on the GM seat. *Observable:* the hire goes ahead with no
      `hire enrichment failed` or `hit point roll failed` on the console
      (either leaves the record or the roll silently absent); the record's
      `terms.signingBonusGp` and `terms.signingBonusOwedGp` both read 40,
      `terms.arrearsGp` 0, and its events end `hired`, `signingBonusOwed`,
      `calamity`, the calamity's note the localized
      `ACKS-HENCHMEN.hire.signingBonusCalamity`. `counters.calamities` is 1,
      `loyalty.permanents` holds one uncompensated `calamity` entry at the
      imported `loyaltyChanges.calamity` figure with that note (none where the
      figure is not imported), and with `autoRollCalamity` off (the walk sets it and
      restores it) a GM-whispered event card speaking as the hire carries
      the Roll Loyalty button (`rollLoyaltySecret`); with it on, the loyalty
      roll opens at once instead. `special.pendingCalamity` stays false and
      the Service tab carries no badge: that flag is the downed watcher's.
      The actor's `system.hp.max` and `.value` equal `rolled.hpRoll`;
      `rolled.hpSteps` holds one entry per level, each with that level's
      cell as its formula; and
      `flags.acks-extras.classes.hpAt` holds `[{level: 2, max}]`. On the
      hireling's character sheet, Service tab, the Signing bonus row reads
      "40 gp owed" in the negative tone, its line "agreed at <place>, not
      paid", and its tooltip names the refusal; Recorded rolls show a Hit
      points row whose tooltip lists each level's roll.
    - The second candidate, with no bonus. *Observable:* `rolled.hpRoll`
      null, `rolled.hpUnrolled` `noClass`, `system.hp` the type's defaults;
      the Hit points row's value is blank, faint, its tooltip naming the
      class text, and no calamity. The third, with the same refused bonus:
      nothing in `rolled.hp*`, no Hit points row, the bonus owed and a
      calamity recorded.
    - `acksExtras.henchmen.openRosterApp(employer)` on the GM seat.
      *Observable:* exactly the first and third hires' rows
      (`.acks-extras-roster__row[data-actor-id]`) carry the "bonus owed" tag
      (`.acks-tag--danger`), each with a tooltip naming the owed figure.
    - On the GM seat, the first hire's Service tab, press **Pay** on the
      Signing bonus row with the purse still empty. *Observable:* both Pay
      and Forgive render as `<button>`s with an `aria-label` and a
      `data-tooltip`; the press shows the module's own refusal
      (`ACKS-HENCHMEN.service.signingPayRefused`; the coin transfer may warn
      beside it), `signingBonusOwedGp` still reads 40, no
      `signingBonusPaid` event.
    - Write an invented `terms.arrearsGp` on the third hire and press
      **Forgive** on its Service tab. *Observable:* `signingBonusOwedGp` 0,
      the events end `signingBonusForgiven`, `arrearsGp` unchanged,
      `counters.calamities` still 1, and the row then offers neither
      control.
    - `mintCoin(employer, <enough>)` and, as the Player seat, press the
      fourth candidate's Recruit button on the location sheet and roll the
      hiring page with a signing bonus chosen until it accepts. *Observable:*
      the purse drops by the bonus, `signingBonusOwedGp` is 0, no
      `signingBonusOwed` event, and the Signing bonus row reads the figure
      in the plain tone with "paid at <place>".
    - As the GM seat, write `signingBonusOwedGp` 40 back onto the third hire
      (`setFlag` on its record), then as the Player seat open its Service
      tab. *Observable:* Pay and Forgive both render as named `<button>`s.
      Press **Forgive**: `signingBonusOwedGp` 0, the events end
      `signingBonusForgiven`, `arrearsGp` unchanged, `counters.calamities`
      still 1, no warning, and no coin moved on the employer.
    - As the Player seat, open the first hire's Service tab. *Observable:*
      Pay and Forgive both render. Press Pay: the employer's purse
      drops by 40 with no warning, `signingBonusOwedGp` 0, the events end
      `signingBonusPaid`, and the calamity and its ledger entry stay.
      The Player's hire, paid in full, records no calamity.
    - Offline only: a seat that does not own the hireling gets neither
      control (`signingControls`) and `forgiveSigningBonus` changes
      nothing and warns nothing (`tools/test-service-view.mjs`,
      `tools/test-henchmen.mjs`).
    The walk also measures, writing nothing, how many `classKey` values the
    world's market candidates and the imported rarity tables name resolve
    through `classForActorAsync`, and prints the unresolved by shape;
    market keys are world state, so an unresolved one is printed as a
    finding, not failed.

    Drive mechanics. The Recruit button picks the seat's assigned character
    before any other, so where the Player seat has one that is not the
    employer, the walk opens `openRecruitDialog(place, id, employer)`
    directly; with none, an employer prompt
    (`select[name="employerId"]`) may come first. The hiring page is an
    `InfluenceApp` with `select[name="mod.signingBonus"]` and
    `[data-action="roll"]`; rig `CONFIG.Dice.randomUniform` to `0.01` (a
    high throw) for the roll and answer each `button[data-action="yes"]`.
    The Player's hire runs on the GM, so the GM polls for the candidate's
    `hired` status and the new managed actor, and the cards it posts are
    created on the GM seat, some after the hire lands: the walk captures
    `ChatMessage.create` on both seats and drains both captures, keeping the
    ids that speak as the employer or a hire, after each Player step and
    once more before teardown. Pay and Forgive carry
    `data-signing`, not `data-action`; a plain `click()` reaches them once
    the sheet has rendered with the Service tab active
    (`sheet.changeTab("service", "primary")`).
    The `noDice` reason (a class whose rows carry no hit dice) is checked
    offline only, in `tools/test-service-view.mjs`.

The reference repair's check in the repair tool (`henchmen.references`) is
walked in docs/lib/TESTING.md, "The repair tool".

21. The weekly arrival split, on step 19's `henchmen/fee-place` and
    `henchmen/fee-employer` (the market `emptyMarket()`, the employer
    holding coin from `mintCoin`). The staged Revised Rulebook must be named
    in `ACKS_TEST_BOOKS`, and the walk reads the figures it should see from
    the imported `availability.arrivalProse` table, never from source.
    - Under a registry layer of the walk's own, at a priority no import or
      override uses, that holds an `availability` document with `arrivalProse`
      left empty (or the table absent in a world that never imported it):
      `createPosting(place, {kind: "henchman", general: true}, employer)` on
      the GM seat, then from the Player seat through
      `executeAsGM("createPosting", …)`, and the posting dialog's submit.
      *Observable:* `{error: "arrivals-missing"}`; the dialog shows no notice;
      no posting, no `searchLedger` row, no fee card, the
      purse unchanged, and `monthAnchorTime` still 0. A directed search
      (`kind: "henchmanByClass"` for a class the walk can price) is not
      refused for this.
    - Set `monthAnchorTime` to a month ago on a market that holds candidates
      and press **Process time** (`processNow`) on the location sheet.
      *Observable:* the candidates and `marketRolls` are unchanged, no warning
      shows, and `processLocation` returns `deferred: "arrivals-missing"`.
    - Remove the layer, connect the staged Revised Rulebook on the GM seat
      and run `cookbookImportTables(["availability"])`. *Observable:*
      `arrivalShares()` holds the three figures on the GM seat; the Ruledata
      Browser lists `availability.arrivalProse` with the page it was read
      from.
    - Post the general henchman search again. *Observable:* accepted; every
      segment's `marketRolls` total equals the sum of its candidate rows'
      `quantity`; per segment the rows arriving first and second weeks, read
      from `availableFromTime` less `monthStartTime` in weeks, hold the
      shares the table gives, rounded as `arrivalSplit` rounds them; none
      arrives in a fourth week. Spot-check three segments against a hand
      split of their totals.
    - In the Ruledata Browser override `firstShare` and `secondShare` to
      other shares, roll the next month (`monthAnchorTime` a month back,
      `processLocation`). *Observable:* the new month's split follows the
      override; reverting the override restores the imported split on the
      next roll.
    The refusal's gate and the split's arithmetic are checked offline
    (`tools/test-henchmen.mjs`); the recipe's shape against the real book is
    `tools/importer/test-recipe-content.mjs`.
22. The henchman shares, imported, absent and overridden, on the Service tab
    of a henchman whose record holds no share of its own (marker
    `henchmen/share-henchman`, built through the hire path so its record is
    the module's: `terms.treasureShare` and `terms.xpShare` read `null`).
    Read the share by `rules/wages.mjs > importedShare("treasure" | "xp")`
    and `importedShareCite`. The layers are this client's, registered at
    priority 30 and lifted at teardown, as step 16's are; the world's own
    import is read first and left as it was.
    - *Imported.* With the world's `wages` document holding `treasureShare`
      and `xpShare`, or each table read off the connected book through
      `TABLE_RECIPES.wages.tables.treasureShare` / `.xpShare` into a
      priority-30 layer. Open the hireling's character sheet, Service tab.
      *Observable:* Terms → **Share** reads the word for the fraction in force
      (`shareKind`) and one figure when both agree. Its tooltip says "the
      imported share" and names the page `importedShareCite` returns, one per
      share where the two differ. Compare in page and report the match, never
      the fraction.
    - *Absent.* Register an empty `wages.treasureShare` and `wages.xpShare`
      (`table: {}`) at priority 30. *Observable:* the row is blank and
      dimmed, and the **Share** label's tooltip is each share's page
      reference alone, joined by `tip.shareSplit`. Register only `xpShare`:
      the row's treasure side is blank beside the experience figure.
    - *Override.* Register an invented `xpShare` at priority 30 with no
      `cites`. *Observable:* the figure is the invented one and the tooltip
      says "no page recorded"; lifting the layer returns the imported figure
      and its page.
    - *The record's own.* Write the henchman's `terms.xpShare` on the record
      flag to an invented fraction. *Observable:* the row reads it and the
      tooltip says "set on this hireling's own record", whatever the table
      holds; writing `null` back returns the table's figure. Open the
      roster: the hireling's row is unaffected.
    The Deal XP half is formation's TESTING.md, "Deal XP". The recipes' shape
    against the real book is `tools/importer/test-recipe-content.mjs`.
23. The cultures a Judge's book names are checked offline. The import's reading
    (a culture written under an ordinal id, its label read off its heading
    and the neutral `Culture N` stand-in where the page prints none, its name
    lists, its palette and its name template) is
    `tools/importer/test-culture-keys.mjs`. What the identity rules do with
    the table (a candidate drawn from one culture reads that culture's label
    in `cultureLabel` and a given name from its list, a declared race,
    `pickCulture` for race `people1` returning the culture that lists it in
    `alsoRaces`, a class's race, its culture and its age column, a name made
    from a culture's template) is `tools/test-henchmen.mjs`. The Location
    sheet's Demographics select listing the table's cultures, Add storing the
    first, is step 17's Demographics bullet. A world with nothing imported lists
    no cultures and the row Add writes carries no culture until the Judge
    picks one (not walked: it needs the `people` document absent).
24. An Irrefusable Offer to a captured monster, through the influence-hosted
    page, on `henchmen/bonus-employer` raised to a level above the captives'
    hit dice and three disposable `monster` actors of 1d8 (tracked as they are
    created, swept by the ledger). The GM page's priority-30 `influence`
    layer holds invented figures: a five-rung result column whose ends leave
    a rigged top roll on the last rung and a rigged bottom roll on the first
    whatever the employer's Charisma, an opposite-alignment figure, three
    starts, and a forced-servitude figure; the walk puts the layer back as it
    found it. Open each offer with `recruitMonster(monster, employer,
    {captured: true})` from `scripts/henchmen/engine/monster.mjs`, the entry
    the roster uses, press **Roll** on the page, and read the monster's
    `flags.acks-extras.record`.
    - *Top roll.* Rig every die to its highest face.
      *Observable:* the page opens (no throw dialog), the roll-complete
      payload names `acceptElan`, and the monster is hired: a record whose
      `special.irrefusableResult` is `acceptElan`, `retainer.managerid` the
      employer, its id on the employer's `monsterHenchmenList`, and
      `loyalty.start` the layer's élan start; no whispered card.
    - *Bottom roll.* Rig every die to its lowest face.
      *Observable:* the payload names `betrayal`, the captive is hired at the
      forced-servitude figure, and one GM-only card says the acceptance is
      feigned.
    - *Not imported.* Shadow the table with an empty one and roll.
      *Observable:* the payload's outcome is null, no record flag, no
      manager, no list entry, and nothing is shown.
    Teardown: the layer restored, the captives taken off the employer's
    monster list, then swept with their cards by ledger.
    Walked by `tools/live/henchmen-hire-terms.mjs`, section 24.
25. The officer's morale modifier on a hired unit, imported, absent and
    overridden. On a location with a marshal and a master mariner in its
    market (the layers are step 16's, the candidates are built through the
    market as step 20 builds its hires), open the location sheet's Mercenaries
    tab, **Hire as Group**, take a troop row and the marshal as officer. Read the group's
    `system.unit.officerMoraleBonus` and the world's `wages` layers.
    - *Imported.* With `wages.officerMorale` read off the connected book
      (`TABLE_RECIPES.wages.tables.officerMorale` into the world layer).
      *Observable:* the field holds the table's figure and
      `commandMorale` is the unit's own morale plus it. Compare in page and
      report the match, never the figure.
    - *Master mariner.* Repeat with the master mariner as officer.
      *Observable:* the same figure.
    - *Mercenary officer.* With `wages.mercenaryOfficers` read off the
      connected book (RR 171), repeat with a mercenary officer, each title in
      turn. *Observable:* the field holds that title's row figure and
      `system.unit.officerLevel` its row's level, not the employer's; report
      the match against the page, never the figures.
    - *Override.* Register an invented `officerMorale` at priority 30
      (`{modifier: 3}`). *Observable:* a new unit's field holds 3; lifting the
      layer returns the imported figure for the next unit.
    - *Absent.* Register an empty `wages.officerMorale` (`table: {}`) at
      priority 30. *Observable:* the field reads `null`, not 0, nothing is
      shown, and `commandMorale` equals the unit's own
      morale. A `mercOfficer*` officer with no `wages.mercenaryOfficers` row
      reads the same.
    The reader and the recipe are checked offline (`tools/test-henchmen.mjs`);
    the recipe's shape against the real book is
    `tools/importer/test-recipe-content.mjs`. Teardown: the layers lifted, the
    group and officer swept by their tracked uuids.
26. The over-command warning, imported, absent and overridden. On step 25's
    location, open the Mercenaries tab, **Hire as Group**, take a troop row and
    an officer, and read the warning the hire raises and the group's
    `system.troopCounts` and `system.commandStatus(commandRungs())` (the
    reader is `rules/wages.mjs`).
    - *Imported.* With `wages.commandCapacity` read off the connected book
      (`TABLE_RECIPES.wages.tables.commandCapacity` into the world layer), hire
      a unit larger than the officer's rung. *Observable:* the warning names the
      unit's two counts and the rung's two counts; compare them in page and
      report the match, never the figures. Hire a unit within the rung:
      *Observable:* no warning.
    - *Under every rung.* Hire any unit under an officer whose level is below
      the lowest rung's. *Observable:* the rank warning, which names no limit.
    - *Override.* Register invented rungs at priority 30 (all nine keys, for
      instance `platoonLevel: 5, platoonInfantry: 12, platoonCavalry: 6` and
      the other two units lower). *Observable:* the warning follows the
      invented counts; lifting the layer returns the imported ones.
    - *Absent.* Register an empty `wages.commandCapacity` (`table: {}`) at
      priority 30, or one with a single key missing. *Observable:* `commandRungs()` is `[]`,
      `commandStatus` is null, and the hire raises no warning and no text.
    The reader, the recipe and the status are checked offline
    (`tools/test-henchmen.mjs`, `tools/test-group-command.mjs`); the recipe's
    shape against the real book is `tools/importer/test-recipe-content.mjs`.
    Teardown: the layers lifted, the group and officer swept by their tracked
    uuids. Not walked live when written.
27. The dwarven castes, read from the supplement. With the By This Axe
    supplement connected, read **Rules tables** (the **Reimport One Shelf (GM)**
    macro). Call `generateOccupation(rand, "dwarf")` from
    `scripts/henchmen/rules/identity.mjs` with a `rand` that returns `0` and
    then `0.99`, and open the `people.dwarvenCastes` RollTable on the
    RollTable shelf. *Observable:* the occupation is a word the page prints, under category
    `caste`, and the table shows four results, each a word read from the page,
    the last covering what the first three leave; compare them with the page
    and report the match, never the words or figures. Then read **Rules
    tables** with the supplement not connected, in a world that has never held
    the table. *Observable:* a dwarf's occupation comes from the occupation
    tables (or is blank where those are absent), no caste is rolled, and no
    "not imported" text appears. The reader and the table's round trip are
    checked offline (`tools/test-henchmen.mjs`, `tools/test-table-docs.mjs`);
    the recipe's shape against the real book is
    `tools/importer/test-recipe-content.mjs`. Teardown: none; the tables read
    are the world's own. Not walked live when written.
28. A market hire's morale base, imported and absent. On a settlement with a
    mercenary candidate, hire one troop type from the market (location sheet →
    **Mercenaries** tab → the handshake on its row, **Attempt to recruit**) and
    open the hireling's sheet, **Service** tab; hover the Morale figure. *Imported.* With `wages.mercenaryWages` read off the connected book,
    the record's `morale.base` is the troop's row figure and the tooltip's first
    part reads "base"; compare with the page and report the match, never the
    figure. Hire the combined composite/longbow entry in a settlement of each
    variant: the figure follows the variant's own row. *Absent.* With the table
    unread (a priority-30 empty `wages.mercenaryWages` layer), hire a troop and a
    henchman: `morale.base` is null on both records, the Morale figure is the
    sheet's own Morale field, and the tooltip's first part reads "base, the
    sheet's own Morale field". Set the sheet's Morale and read the Service
    figure follow it. *A specialist.* Hire a rower or sailor, a navigator (or a
    scout), a marshal and any other specialist from the **Specialists** tab the
    same way. With `wages.specialistMorale` and `wages.officerMorale` read, each
    record's `morale.base` is its group's figure (the marshal's is the officer
    one, the rower's the crew one, the navigator's its own, the other
    specialist's the standard one), and the Service figure and the tooltip's
    "base" part follow; compare each with the Morale paragraph and report the
    match, never the figures. With `wages.specialistMorale` unread (an empty
    priority-30 layer) the rower, navigator and other specialist record null and
    the Service figure is the sheet's field, while the marshal still takes the
    officer figure. *A group.* **Hire as Group** a combined composite/longbow
    entry in a settlement of each variant; the stack's base morale follows the
    variant's row, not null. The starting loyalty is step 29's. The readers and
    the hire's base are checked offline (`tools/test-henchmen.mjs`,
    `tools/test-service-view.mjs`, `tools/test-henchmen-engine.mjs`; the recipe's
    shape against the book, `tools/importer/test-recipe-content.mjs`). Teardown:
    the hirelings swept by their tracked uuids, the layer lifted. Not walked live
    when written; the specialist and group cases were added later and are
    unwalked.
29. A hire's starting loyalty, imported and blank. **First live checks, before
    anything is built on them:** `actor.update({"system.retainer.loyalty": null})`
    on a kept hireling reads back null (core's `NumberField` declares no
    `nullable`, and the framework default is nullable); blanking the Loyalty field
    on the character sheet's Stats tab (a hireling's) and on the Follower Card
    submits null and not zero; and core's own header Loyalty button, pressed on a
    hireling whose field is empty, is refused by lib's `patches/loyalty-roll.mjs`
    with the warning below and does not throw. Whether a custom update option
    (`LOYALTY_WRITE_OPTION`) reaches the primary GM's `updateActor` hook from
    another seat is live-only: hand-type a score into a hireling's Stats-tab
    Loyalty field as the Player seat, with a GM seat connected.
    *Imported.* With `influence.loyaltyChanges` (RR 166) and `wages.baseLoyalty`
    (RR 171) read off the connected book, hire a henchman from the market and a
    mercenary officer (a `mercOfficer*` specialist). *Observable:* each record's
    `loyalty.start` is the page's figure for its kind (compare with the page and
    report the match, never the figure), core's `system.retainer.loyalty` equals
    the effective score, and the Service panel's Loyalty figure and its start part
    show it. Gain a level on the henchman and suffer a calamity: each records a
    `levelGain` / `calamity` ledger entry at the imported figure (times the
    levels gained, for the first).
    *Blank.* Lift the layer (a priority-30 empty `influence.loyaltyChanges`) and
    hire a henchman. *Observable:* `loyalty.start` is null, core's field reads
    null, and the Service panel's Loyalty figure, its start part, the roster's
    Loyalty value, the Rolls tab row, the Stats tab field and a Follower Card show
    nothing, each with the page reference (RR 166) as its tooltip and no "not
    imported" text. Press the Service panel's Loyalty row, the roster's Loyalty
    throw, the Rolls tab row and the header button: each is refused with the
    warning "<name> has no loyalty score to roll with. Set one on the sheet's
    Loyalty field." and no roll or page opens. Suffer a calamity with the figure
    unread: the counter and the event log advance, the ledger gains no entry.
    *Typed.* Type a score into the hireling's Stats-tab Loyalty field. *Observable:*
    the panel shows that score labelled as set on the sheet's Loyalty field, then
    the record's `loyalty.start` is the score less the permanents counting, the
    employer's Charisma and the employer's powers (the primary GM's client writes
    it), a loyalty roll opens, and a later calamity at an imported figure adds to
    the typed score. *Absent export.* Hire a henchman with every layer lifted and
    import the sheet's PDF form with a Loyalty value (`enrollHenchman`): the start
    is the value less Charisma and powers, as before. Teardown: the hirelings swept
    by their tracked uuids, the layer lifted, the world's `loyaltyChanges` read
    again. Not walked live when written.

30. A market whose class is not known posts, rolls and charges nothing: walked
    in docs/location/TESTING.md, step 27. Not walked live when written.
31. The followers dialog, on the real import. *Fixture:* a kept character whose class
    matches a class the book's Followers by Class table prints, with a stronghold
    the "has X" chain finds (an item or flag the dialog reads) and a level at or
    above the imported arrival level. *Imported.* Import the Rules tables from the
    connected book (`Compendium Packs → ACKS II — Extras → Macros → ACKS Extras
    Macros → Import from your books`, **Rules tables**) and open the Ruledata
    Browser (`Settings tab → Game Settings → ACKS II — Extras → Imported Rules
    Tables → Open Ruledata Browser`): `followers` lists `arrivalLevel`,
    `platoonSize`, `followersByClass`, `troopTypeTables`, `companionLevel` and
    `followerLoyalty`, each with its page; compare each with the page and report
    the match, never the figure. Run `Compendium Packs → ACKS II — Extras →
    Macros → ACKS Extras Macros → Generate Followers (Selected)` with the
    character's token selected. *The prompt:* a Class select and a Troop table
    select, each inside its label; the Troop table select lists "No type rolled"
    and then every troop table under its imported heading, in print order, and
    stands on the class's first linked table. Change the class to one that
    grants no troops: the select stands on "No type rolled", disabled, with its
    reason shown; change it back and it re-selects. A class that lists several
    tables preselects the first and lets another be picked. A Player seat that
    owns the character (and has a stronghold for it) opens the same prompt with
    the same options, but only the class's own tables are enabled: "No type
    rolled" and every other table stand disabled, and a linked table it picks
    rolls. *The card:* the troop line names the die each type was
    rolled on (the die its table's own bands reach), and hovering the types shows
    the table's heading and page; a companion line lists levels rolled on the die
    the companion bands reach; the troop and apprentice lines show the level
    their row printed, and hovering it shows the class grid's page. Pick "No type rolled": the troop line lists no types. *Gate.* One
    level below the arrival level, a Player seat is warned (the character, their
    level, the arrival level and the page) and nothing opens; a Judge seat is
    warned and the prompt opens. *Blank.* With `arrivalLevel` or any of the four
    tables unread (no import, or an empty priority-30 layer for it), the same
    macro returns at once: no dialog, no notification, no chat card, nothing in
    the console. *Override.* Write `arrivalLevel` as a Judge's table in the
    Ruledata Browser: the gate follows it, and the warning's page part is absent.
    *Levels.* A grant that prints no level reads without one on the card (no
    first or zeroth level stands in); a grant that prints one shows it.
    *Platoons.* With `platoonSize` read, a troop grant lists one platoon type,
    with its roll, for each full platoon of that size and one more for a part of
    one: a count of exactly two platoons lists two, a count one troop over lists
    three, and a count of zero lists none; the types name the page. With
    `platoonSize` unread the troop line posts with no platoon types. The readers,
    the prompt's options and the card are checked offline
    (`tools/test-henchmen.mjs`; the binding, `tools/importer/test-followers-binding.mjs`;
    the recipes' shape against the book, `tools/importer/test-recipe-content.mjs`).
    Teardown: the layers lifted, the chat cards the run posted swept by their
    ids. Not walked live when written.
32. A hire's attributes, imported and absent. Hire a market candidate as step 28
    does (location sheet → **Mercenaries** tab → the handshake on its row,
    **Attempt to recruit**) and open the hireling's sheet. *Imported.* With `people.hirelingAttributes` read off
    the connected book, the character sheet's six scores are the six recorded
    ones, the hireling's **Service** tab shows the Attributes row under its
    recorded rolls with those six scores in the sheet's order, and hovering it
    names each score then the page (JJ 252); compare the formula with the page
    and report the match, never the figure. *Override.* In the Ruledata Browser
    (`Settings tab → Game Settings → ACKS II — Extras → Imported Rules Tables →
    Open Ruledata Browser`) write
    `people.hirelingAttributes` with an invented formula: the next hire's
    scores are thrown with it, and removing the override restores the read.
    *Absent.* With the table unread (a priority-30 empty
    `people.hirelingAttributes` layer), hire a second candidate: the hireling
    keeps the character sheet's own scores, the Service tab has no Attributes
    row, the roster's rolled line holds no scores, and the candidate carries no
    recorded attributes. Nothing throws on either path. The reader and the
    hire's no-attribute path are checked offline (`tools/test-henchmen.mjs`; the
    recipe's shape against the book, `tools/importer/test-recipe-content.mjs`).
    Teardown: the hirelings swept by their tracked uuids, the layer lifted. Not
    walked live when written.

## Owner controls from a Player seat

Walked by `tools/live/henchmen-owner-controls.mjs`, steps "toggle", "roster" and
"posting", on the GM seat and the Player seat. Written from the code and not yet
run when it was added. A GM's seat owns every document, so only a Player seat
proves an ownership gate.

**Fixtures**, each a `character`, kept and found by marker, and shaped again at
each step's start (the walk's `shape` is idempotent; a kept fixture carries
whatever the last run left):

| Marker | Shape |
|---|---|
| `henchmen/owner-employer` | the Player owns it; linked; the roster's employer |
| `henchmen/owner-employer-2` | the Player owns it; out of service; the transfer target |
| `henchmen/foreign-employer` | the Player does not own it; out of service; absent from the transfer list |
| `henchmen/owner-hireling` | a henchman of the first, the Player owns it; its ledger is rewritten to one uncompensated entry at the toggle step's start |
| `henchmen/owner-merc` | category mercenary, a hireling of the first, the Player owns it |
| `henchmen/owner-foreign-hireling` | a henchman of the first with the Player's ownership withdrawn; one compensated entry, for the read-only tick |
| `henchmen/owner-dismiss` | the hireling Dismiss acts on; put back on the first employer's list at that step's start |
| `henchmen/owner-market` | an `acks-extras.location` with a market (`emptyMarket`), the Player owns it; a class override set, no posting and no special hire at the posting step's start |
| `henchmen/swap-from` | a linked character Player A owns; the employer step 6a transfers from |
| `henchmen/swap-to` | a character only Player B owns, out of service; the employer step 6a transfers to |
| `henchmen/swap-hireling` | a henchman of `swap-from`, Player A owns it; put back on `swap-from` with A's ownership at step 6a's start |
| `henchmen/owner-npc` | a character standing for an NPC; the Player owns it |
| `henchmen/foreign-npc` | a character standing for an NPC; the Player does not own it |

Build a missing one with a linked `character`; `enrollHenchman` puts it in
service and gives the employer's owners ownership, which the walk then sets as
the table says. Core's roster refuses a character another actor already lists,
and its removal clears the manager and leaves the retainer switch on, so a
fixture is taken off every other list before it is put on the first.

**Steps and observables** (Player seat unless noted):

1. *Toggle, Service tab.* The hireling's Service tab draws the compensated
   toggle as a named button; pressing it sets the entry `compensated`, moves the
   loyalty figure by the entry's delta and logs an `adjustment`, and the entry
   stays in the ledger.
2. *Toggle, Roster.* The Roster window's row for the hireling, opened, draws the
   toggle on the entry; pressing it restores the entry and the figure. The
   foreign hireling's opened row draws the read-only tick and no toggle.
3. *Roster controls.* The henchman row draws Calamity, Penalty, Transfer and
   Dismiss and neither throw die; the mercenary row draws Morale, Transfer and
   Dismiss; the foreign hireling's row draws none of the four.
4. *Calamity, with `autoRollCalamity` held on and then off* (the world's value
   is read, reported and restored). The counter rises by one and a `calamity`
   event lands; no `ThrowDialog` or `InfluenceApp` renders on the Player seat;
   the GM seat receives the calamity card with its loyalty button; the Player
   pressing the card's throw and waive buttons (where the chat log draws the
   card) opens no window and logs nothing.
5. *Penalty.* One uncompensated entry is added to the ledger.
6. *Transfer, with the setting on.* The select lists `owner-employer-2` and no
   character the Player does not own (`foreign-employer`, and the employer
   itself, are absent); choosing the second employer moves the hireling: its
   manager and the record's `employerUuid` name it and only it lists the
   hireling; the transfer's own calamity opens no throw window on the Player
   seat. The step does not transfer back; the next start does.
6a. *Transfer carries ownership, GM seat and two Player seats.* The step
   asserts each fixture's shape first: `henchmen/swap-from` owned by Player A and
   `henchmen/swap-to` owned by Player B only. The GM's Transfer moves
   `henchmen/swap-hireling` from the first to the second. Then `actor.isOwner` on the hireling is true
   on B's seat and false on A's, B's seat draws the row's controls and A's draws
   none (the row follows `owned`), and the hireling's `ownership` holds B at
   Owner and no key for A. Step 6's Player-seat transfer, which runs between two
   characters Player A owns, leaves A's `isOwner` true and writes no deletion; a
   refused ownership write on a Player seat, if one is seen, raises
   `transferOwnershipFailed` and leaves the move standing.
7. *Dismiss, last.* Pressing it on `owner-dismiss` and confirming takes the
   hireling off the first employer's list, clears its manager and logs a
   `dismissed` event. Core's `delHenchman` leaves a dismissed character's
   retainer switch as it was, so the switch is reported and not asserted.
8. *Posting and the Recruitment-tab drop*, on `owner-market`. Preconditions are
   asserted and reported, never supplied: the imported arrival shares and the
   search fee for the place's class (a Judge's post with no employer needs no
   purse). The Player's Post a search window and the GM's both offer the general
   kind and "Henchmen by level". A real `drop` event carrying `owner-npc`'s uuid on
   the Player's place sheet, Recruitment tab, adds one special hire naming it, its `origin` `owner`;
   the same drop of `foreign-npc` adds none (the first drop is the control that
   the event reaches the handler). The step takes the hire off by its id. On the
   GM seat, the window's own submit of "Henchmen by level" at the first level it
   lists posts a `henchman:<level>` posting and raises exactly one notice (`info`), `posting.levelOnlyNotice`,
   and the posting is closed by its id. No offline suite renders the dialog or
   the sheet; `tools/test-posting-roles.mjs` covers `createPosting`'s sender
   checks.

**Mechanics learned.** The GM seat finds the cards a Player seat posts through
a `createChatMessage` hook it installs at the start, and its ledger lists those
by id; a card's author sees the card and its buttons, so a button's press is
the check that the handler refuses. The loyalty-figure check assumes the
entry's delta does not reach the score's upper bound.

The script does not drive the Player's own submit; a probe did (2026-11-27,
10 checks). `owner-employer` holds no coin, so a Player's level-only post for
it is refused with `ACKS-LIB.money.insufficient` and nothing is posted: fund it
first from the GM seat with `lib/money.mjs` `mintCoin`, and afterwards
`sinkCoin` what is left so the purse reads as it did. Funded, the post names
the employer, records the week's fee in `feesPaid` and lowers the purse by it.
A blank level is refused with `posting.error.level-required` and posts
nothing. Foundry echoes each notice to the console, so a console recorder
that compares against the notices' text keeps them apart from real errors.

**Teardown.** The fixtures stay. The cards the run's calamities and transfers
posted are tracked by id on the GM seat and swept by that list alone
(`api.sweepTracked`), as is the fee card the Judge's post throws. The world's
`autoRollCalamity` is restored.

## Teardown

Nothing is swept: the fixtures stay, and the next run brings them to shape
and retires the series the create paths left. Step 20 is the exception: its
hires, cards and coin rows are swept by their tracked uuids, and only its
two fixtures stay. Restore the layers, the limit
policy and the client state the walk changed, and remove the `influence`
document if the run imported it. Quote the driver's closing `kept` and
`reused` lines: a run after the first builds only its hires and cards.
