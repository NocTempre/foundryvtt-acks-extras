# Character sheet — live-test recipe

Format per docs-doctrine: fixtures → steps → observable → teardown. Server and
driver mechanics are `C:\Proj\acks-rules\TEST_ENVIRONMENT.md`.

## Fixtures

- A disposable `character` actor. On it: a `spell` item (step 14's cast column needs one), a `weapon` named after a RAW weapon
  that can be held one- or two-handed (a sword), a second weapon that is
  thrown as well as swung (a dagger), a shield `armor` (`system.type`
  "shield"), a suit `armor`, an `item` "Torches (6)" with a quantity, an
  `item` "Backpack" annotated so it declares a capacity, an `item` "Rations"
  with a quantity, an `ability` carrying at least one throw, an `ability`
  carrying none, and a `money` stack. Set `system.hp` to a wounded value
  below the maximum. Grant the Adventuring proficiency with
  `grantAdventuring(actor, [])` (`classes/grants.mjs`), the call chargen and
  the level-up wizard make.
- A second disposable `character` to serve as a hireling (`retainer.enabled`
  with the first as manager, and its id on the first's `henchmenList`).
- Disposable ActiveEffects on the first: one with a status id from
  `CONDITION_SAVES` (e.g. `restrain`) and `duration: {value: 6, units:
  "rounds"}`; one change of each type the sheet reads, each `{key, type,
  value: "<n>"}` with no `mode` — `add` and `subtract` on `system.save.mod`,
  `override` on `system.saves.death.value`, `multiply` on
  `system.saves.spell.value`, `downgrade` on `system.saves.implements.value`;
  and one timer per remaining unit — turns, seconds, minutes, hours, days,
  months, years — one of them backdated with `start: {time:
  game.time.worldTime - 3600}` so part of its life has run.
- Optionally an imported class document bound through the picker, for the
  Class tab's preview and the band's threshold.
- For the party cell: a disposable scene, ACTIVATED, holding a token of the
  first actor, a token of the hireling, and a token of a disposable monster
  actor flagged as a summon.

## Core drive mechanics (non-obvious, learned live)

- **The sheet is the default for characters**: a fresh actor opens on it.
  Reach the system's sheet through Sheet Config; both must open on the same
  fixture with no console error.
- **Fold state is on the USER**: `game.user.getFlag("acks-extras", "sheetFold")`
  keyed by actor id — check there, not on the actor.
- **Pins split by owner**: `actor.flags["acks-extras"].sheet.pins` holds
  actor-owned roll ids, timers (`timer:<effectId>`, `light:<id>`) and
  resources (`res:<key>`); an item's roll pins as the item's own
  `system.favorite`.
- **`_prepareContext()` is the probe**: construct the sheet and await it in
  page context to read the frame model and every panel without a screenshot.
  `acksExtras.characterSheet.snapshotFrame(actor)` and `buildFrameModel(snap)`
  give the rail decisions alone.
- **Rail menus are DOM, not applications**: the movement, grip and light cells
  append `.acks-extras-frame__menu` to their rail; a pointerdown
  outside closes it.
- **The system's save keys are `blast` and `implements`** (acks 14.1.0; the
  lib's `saveKindOf` also reads a `breath`/`wand` key).
  Assert against `system.saves.blast`, and roll through
  `rollById(actor, "save:blast")`.
- **An effect's duration is `{value, units}` and its start is `start`**:
  `duration.rounds`/`turns`/`seconds` and `duration.combat` are Foundry 14
  shims that log once per session — create with `duration: {value, units}`,
  backdate with `start: {time}` instead of advancing world time. Outside
  combat Foundry restates a rounds or turns effect in seconds through
  `CONFIG.time.roundTime`/`turnTime` (`duration.units` reads `seconds` and
  `remaining` is in seconds; a zero length reads `Infinity` and *None*). The
  clock converts back, so assert the clock string (`6r`, `3t`), not the
  prepared fields.
- **A scene created in a world with no active scene is activated by core**
  and drawn at once. On a client whose canvas has never drawn a scene, a
  token or effect written before `canvasReady` throws inside core
  (`addChild`, `OBJECTS`: the render-flag queue is made by the first draw).
  Await the hook before placing anything on it:
  `await new Promise((r) => Hooks.once("canvasReady", r))`.
- **Starting a combat**: the system's `startCombat` opens the Surprise Matrix
  and never sets the round, and it reads every combatant's token
  disposition, so the combatant needs a token on the viewed scene
  (`Scene.create`, then a token from `actor.getTokenDocument()`,
  `Combat.create({scene})`, a combatant with `tokenId` and `sceneId`).
  `combat.nextRound()` is what starts it, and posts a *Round N has started*
  chat message each call — teardown deletes them. An effect created once the
  combat is started stamps `start.combat` and counts from its own round; one
  created before counts from the combatant's `roundJoined`. Core refreshes
  every registered effect's duration on round start, so the clock is current
  after `nextRound()` with no re-prepare; deleting the combat restates the
  effect from its FULL value in seconds.
- **A month is approximate**: Foundry converts months through the calendar's
  average month and counts the remainder up, so a fresh two-month effect
  answers `remaining 3`; the clock caps it at its total (`2mo`).
- **A template field named `mod` calls the system's Handlebars helper**, not
  the field, and prints `N/A`. The system registers `mod`, `add`, `mult`,
  `readonly`, `getWeight`, `stoneWeight` and a few more; a context key with
  any of those names is shadowed.
- **DocumentSheetV2 disables every form control on a read-only sheet**, so an
  observer's buttons — the fold, the tab strip, the rail menus — go dead
  unless re-enabled; the sheet re-enables its view-only actions after render.
  Assert with the Trusted Player seat, whose fold must write that seat's own
  user flag.
- **Page scripts longer than about twenty seconds time out in a hidden
  pane.** Drive the sheet in short steps (one tab per script) and read the
  results back between them; a long script's writes still land, which is how
  a fate point ended up awarded twice.
- **`rollSave` opens the system's roll dialog** unless the skip key is held;
  dispatch a `MouseEvent` carrying `game.settings.get("acks", "skip-dialog-key")`
  to roll straight to chat, or the script waits on a dialog forever.

## Steps

1. Open the fixture. *Observable:* the band sits in the window header with
   the name field and the XP bar; the art row shows five save cells and the
   six right-rail cells; the tab strip reads Rolls · Abilities · Equipment ·
   Stats · Class · Followers · Notes · Effects (Magic absent for a non-caster,
   Trade for a non-trader);
   no console error at open.
2. Rails. *Observable:* the heart shows the current HP with a partial fill;
   the AC cell cycles shield → without → unarmoured on click and the figure
   changes; the movement cell opens its menu and picking Combat changes the
   figure; the grip cell reads both hands open with no weapon drawn, one
   clenched after Draw from its menu, both joined after the two-handed grip;
   the light cell reads the dark at 0′, and a torch readied and lit reads the
   torch glyph with its reach and an amber fill.
3. Riders. *Observable:* the restrained effect rides on the Paralysis cell
   (image, clock, corner glyph, red tone); the save-modifier effects colour
   every save cell with the net signed number — the subtraction lowers it,
   the override reads as its difference from the source, the downgrade as
   help, the multiply as harm in warn tone; a save cell with both a rider
   and a modifier is split. Clicking a save cell makes the system's save
   roll (a chat card).
4. Rolls tab. *Observable:* every group lists; the five adventuring throws
   appear once, as `adv:*` rows under Adventuring, and no `abl:` row names
   the Adventuring item (an Adventuring row that a held skill's throw beats,
   and its roll, are `tools/live/character-sheet-adventuring.mjs`, below); the sword shows one melee row,
   at the die of the grip it is held in, and the dagger a thrown row; clicking a row makes the roll
   through core's pipeline (a chat card, the module's attack card format);
   the pin on a save row writes the actor flag, the pin on a weapon row flips
   the item's favourite. A crossbow's missile row, clicked and then starred
   and fired from the fold's pin bar: *Observable:* both post a MISSILE attack
   whose terms carry Dexterity and no Strength. The pin stores the row id
   `wpn:<itemId>:atk:missile`, and a reader that keeps one segment after the
   item id rolls every weapon row as melee.
   The throwless ability: *Observable:* it is a row under *Post to chat*,
   ending in an eye, and no ability with a throw is in that group. Click it:
   the system's item card posts. Pin it: the item's `system.favorite` is
   true, and the fold's pin bar shows its chip with the eye, which posts the
   card too. Unpin it: the favourite clears and the row stays. Click the
   ability row with a throw: the roll dialog opens (abilities TESTING step
   15); hold the system's skip key and it does not.
5. Equipment tab. *Observable:* worn gear sits at its slot, the backpack shows
   a capacity bar and contents, the coin stack lists under Coin & valuables;
   drag the sword onto the Main hand slot — it is drawn (`system.equipped`
   true) — and back onto the Carried column — sheathed; drag the rations onto
   the backpack — stored (`containedIn` set) and its take-out control appears.
   Annotate, split and the container lock cycle each write. Dividing a
   stack and joining two rows by a drop are walked in docs/lib/TESTING.md,
   "Coin: one stack, moved and never copied", step 3; the coin row there
   reads its count, its worth and its weight. The **Purse** rule under the
   carried rows, with its two selects and the gather control, is step 12 of
   the same recipe, and the world's reach note step 17.
   The sword drawn alone in the two-handed grip (from the grip cell's menu,
   or by itself with the two-handed style trained) lists as **one row
   spanning Main hand · Off hand** (`.is-span`, both labels behind one
   bracket), and the two hand slots return, separate, when it is sheathed or
   the shield is drawn beside it. A bow drawn lists as the same spanning row
   with no grip control, so no empty off hand is offered beside it; drop the
   readied torch on the row and the hand overflow names both while the torch
   comes back off. Drop the torch STACK (the `item`) on a hand place:
   *Observable:* a `weapon` "Torch" appears drawn in the main hand, the stack
   reads one fewer, and the hands badge reads 1 / 2; the same stack dropped on
   the belt is refused with a notice naming the place. Two one-hand weapons
   (two daggers): draw both by their row controls — *Observable:* the first
   lists under Main hand and the second under Off hand, 1 / 1 each, the style
   reads Dual Wield; drag the second onto Main hand — it moves there
   (`flags.acks-extras.hand` = `main`) and the first shifts to Off hand; drag
   it onto Off hand — back, `off`; sheathe it — the flag is gone. Add the character to a
   party formation as its mapper: *Observable:* the badge reads 2 / 2 with
   "2 held for mapping" visible beside it, not in a tooltip, and the torch
   dropped on a hand comes back off with the same clause in the notice.
   Wear the harness (created from the system's
   compendium and annotated, so its Construction tab shows the figure under
   **Secures**) with three small items loose: the Load bar shows a **dashed
   phantom** (`<s>`) running on from the fill, the header reads the carried
   figure after the burden, and the bar's tooltip names the weight forgiven;
   take the harness off and the phantom shrinks to what the worn clothing
   weighs, and with no clothing worn it goes. A belt pouch worn beside the
   harness and a scabbard shows no count on the belt. A helm and a coif at
   the head read *1 / 1* with no tint and both counts in the badge's tooltip;
   a second helm tints the place (`is-full`); declaring the coif magic on its
   Details fold keeps *1 / 1*, and a second magic piece at the head
   tints.
6. Stats tab. *Observable:* an attribute edit submits and the modifier
   follows; the weapon buckets open to weapons; the hit dice roll asks first
   and writes a new maximum; the throw fields submit.
6a. Morale, on three characters: the hireling, a disposable `character` no
   player owns (default ownership NONE, no player OWNER), and one the Player
   seat owns. Read `actor.hasPlayerOwner` on each first — the predicate keys
   on it. *Observable:* the first two show a Morale field at the foot of the
   Throws column and a Morale row on Rolls (the hireling's in the Retainer
   group beside Loyalty, the NPC's in a Morale group); the player's shows
   neither. Type a value into the NPC's field: `system.details.morale` holds
   it, and pressing its Rolls row posts a morale throw carrying it. The
   hireling's Retainer block on Stats holds Wage and Loyalty only.
7. Class tab. *Observable:* with a bound class the preview lists the next
   row's deltas; raising XP to the threshold turns the band and the tab gold
   and shows the Level up button, which opens the classes wizard.
   Back on the band, press the XP bar and drag: the WINDOW moves, as from
   the title bar; `system.details.xp.value` is unchanged and no tab opens.
   The class glyph before the name still opens the Class tab.
7a. Service tab, on the hireling fixture. *Observable:* the strip holds
   Service between Trade and Followers and the band's chip names the
   employer; the employer's own sheet holds no Service tab. The panel's
   contents, the owed-calamity badge and dot, and the seat gates are walked
   in docs/henchmen/TESTING.md, step 1a; here, press the Loyalty row: the
   loyalty throw posts, as from Rolls; star it: the folded bar carries it.
8. Followers tab. *Observable:* the hireling's Follower Card renders with the
   four controls; Roster opens the roster app. With a waged hireling and
   nothing due the rule reads what the payroll costs a month and the days
   until the next wage falls due, and draws no Pay wages chip; with a month
   due it reads the wages due and draws the chip,
   whose press is walked in docs/henchmen/TESTING.md, steps 5b and 5c.
9. Effects tab. *Observable:* every timer lists under Timers with its unit
   mark (`6r`, `3t`, `30m`, `1h`, `3d`, `2mo`, `1y`; seconds climb, `90s` to
   `2m`, `5400s` to `2h`) and a bar in tone, the backdated one part-spent;
   the restrained one also lists under Riding on a save; each modifier line
   carries a glyph for its type (`+2`, `−1`, `=10`, `×2`, `≤12`); starring
   one puts a chip on the folded bar; fate award and spend write. A timer
   effect's row and a modifier's row each start a drag carrying the effect's
   uuid (`{type: "ActiveEffect", uuid}`); a light's row starts none.
10. Fold. *Observable:* the chevron narrows the window to the card — band,
    portrait, rails and the pin bar with the starred rolls and timers — and
    the user flag records it; unfold restores the tabs; the state survives a
    close and reopen.
11. Player seat. Join as a player owning the fixture: everything above,
    the tools rail's Source cell included (the walk
    `tools/live/character-sheet-add-proficiency.mjs`, step 7, presses it and
    reads the notice); as an observer of it: no tools rail, no controls, the
    fold still works.
12. The system's sheet. Switch the fixture to it through Sheet Config.
    *Observable:* the wear buckets, the class picker control, the Storage tab
    and the roster header button all still appear there.
13. The system's windows. Click Generate Scores and Modifiers on Stats, Tweaks
    on the tools rail, and the HP cell with hit points at zero. *Observable:*
    each opens the system's own window — the Scores Generator, Attribute
    Bonuses, Tweaks, Mortal Wounds — titled for the character; a "could not be
    reached" notice means the bridge is reading the wrong half of the
    system's sheet class chain (the four live on two classes).
14. The party cell, on the disposable scene. *Observable:* with the hireling's
    token on the scene the cell reads `1`; set the monster token's actor
    flag `summonedBy` to the first actor's uuid (the cast menu has no *Bind*)
    and the cell reads `1*`; set `pendingCalamity` on the hireling's henchmen record
    and the cell turns red; picking the hireling from the menu selects its
    token; *Release* (cast menu) clears the flag and the asterisk; deleting the hireling's
    token drops the figure to `0`. With a formation whose party token is on
    the scene the cell shows the marching-order glyph and its member count
    and opens the party sheet. Count renders with
    `Hooks.on("renderAcksCharacterSheet", …)`, then move the hireling's token
    a few squares (`{animate: false}`): *Observable:* the count does not
    move. Rename the token: it rises by one — a move touches nothing the cell
    reads, and a rename does.
15. The Mount line. Walked with the drop that fills it, from a player's seat:
    `docs/lib/TESTING.md`, "A mount bound by a drop".
16. The Notes tab, on a fixture whose notes and biography each hold eight
    paragraphs. *Observable:* on the Notes tab the prose's `clientHeight`
    equals its `scrollHeight` (710 px at base 14) and its `max-height` is
    `none`, the frame's scroller carrying the length; the art row's prose
    beside the portrait stays a 130 px snippet that scrolls in place.

## Type scale (the `fontScale` knob)

**Fixture.** One populated `character` — the sheet has to hold weapons, gear,
an ability, an effect and a follower before a scale change can be judged.

**Drive.** The opening width is computed at CONSTRUCTION (`atTypeScale`), so a
setting change does not resize an open window: close the sheet, set the
setting, `actor._sheet = null`, and render again. Read the result off computed
style rather than a screenshot — `--acks-extras-k`, and the font-size of the
root, `.window-header` and `.window-content` (three separate answers; core
pins its own size on the latter two).

**Steps and observables.** At each of base 12, 14 and 18:

- Width is `900 × base/14` (771 / 900 / 1157) and the folded card is
  `400 × base/14` (343 / 400 / 514). Fold and unfold and confirm both.
- `--acks-extras-cell` computes `32 × base/14`, and the root, header and
  content font-sizes all equal the base.
- The title band fits its header: the band's bottom sits *above* the header's,
  not below it. It was clipped by 3.5px before the header's `flex: 0 0 auto`.
- Walk all eight tabs. Diff `scrollHeight - clientHeight` and
  `scrollWidth - clientWidth` per element against the same reading at base 14:
  the only elements that may grow are `__scroll` (the designed scroller) and
  the visually-hidden `.acks-sr-only` / `.window-title` boxes, whose text
  overflows a 1x1 clip either way. Anything else growing is a real clip.
- The place column collapses when the DRAWING outgrows the frame, not at a
  fixed pixel count: step `setPosition({width})` down and watch
  `__where-label`'s display. It goes `none` below 840px at base 14 and below
  1080px at base 18 — the same 60em either way. A collapse at the same px
  width at both bases means the `@container` thresholds went back to px.

**Teardown.** Delete the actor by id and set `fontScale` back to 14 — it is a
client setting, so a raised value follows you into the next session's test.

## Teardown

Delete both actors, the monster, the scene, any combat and the chat messages
the rounds and the save roll posted, and confirm `game.actors`,
`game.scenes`, `game.combats` and `game.messages` no longer hold them; clear
the user's `sheetFold` flag of the fixture id
(`update({flags: {"acks-extras": {sheetFold: {[id]: new foundry.data.operators.ForcedDeletion()}}}})`),
and unset the flag itself when that leaves it empty and the run created it.

## Training on Stats

**Fixtures.** A character actor you create; one class whose training effect
writes weapons by size and missile (`missile:all,melee:tiny,melee:small,
melee:medium`), armour `medium`, styles `weaponShield`; one imported *Martial
Training* proficiency. Apply the class to the character.

**Drive mechanics.** The Training block's model is `panels.stats.training`
from `_prepareContext()` — `groups[].members[]` carry `on`, `edited`,
`locked`, `others`, `token`. A scripted edit is `toggleTraining(actor,
"weapons", token, {create: true})` from `scripts/classes/training.mjs`, or
the real pill click with the pencil armed. The view is
`game.user.getFlag("acks-extras", "trainingView")`. Read the grant back from
the effect carrying the `fromClass` flag: its `changes`.

1. Open Stats. *Observable:* Fighting styles as five pills; Weapons under
   six category headers (bows and crossbows are one, *Bows & Crossbows*) each captioned *narrow*, every weapon of the table
   exactly once across them, no *Elsewhere* group; Armour as five rungs lit
   to Medium plus a Shield pill; the note names the class. The pills do not
   answer the mouse.
2. Press the view button twice. *Observable:* *By size* — Tiny/Small/Medium
   melee headers lit (*broad*), Large dark, Missile lit, the staff sling under
   Medium; *No grouping* — one *Any weapon* header (*unrestricted*), every
   weapon inline. A third press returns to *By category*. Reopen the sheet:
   the last view stands (user flag).
3. Press Edit. *Observable:* the chip goes gold, the editing hint shows, the
   pills become buttons. Click *Lance* (a large weapon whose category the
   class does not complete — a weapon that completes one, such as the
   two-handed sword, collapses into its category token instead, which is the
   canonical form and not a fault). *Observable:* the grant gains `lance`
   after its four clauses, the pill lights and wears a dot, *Reset to class*
   appears. Click the *Large melee* header's toggle (size view). *Observable:*
   the grant is rewritten as `missile:all,melee:tiny,melee:small,melee:medium,
   melee:large`, the lance's dot is now on every large weapon. Click *Reset to
   class*. *Observable:* the printed four clauses return, no dots, no Reset.
4. Armour, still editing. Click *Light*. *Observable:* `armourProficiency`
   is `light`, Medium goes dark and wears a dot. Click *Shield*.
   *Observable:* `styleProficient` loses `weaponShield` (the fixture grants
   it); the Shield and the Weapon & Shield style pills go dark, each with a
   dot. Click *Shield* again: both light, the dots clear. Reset.
5. Add the Martial Training item with a swords pick. *Observable:* sword
   pills the class does not grant light; in edit mode each is disabled with
   the item's name in its tooltip; the class's own sword pills still toggle.
6. Effects tab. *Observable:* no Class modifiers section; the training row
   under *Managed by the module* is locked and its control jumps to Stats.
   No training control opens core's Active Effect window.
7. Join as the Trusted Player seat: on a character it owns, the pencil
   works; on one it observes, the view button cycles and the pencil is
   replaced by *view only*.
8. A character with no class: Edit, click a style. *Observable:* an effect
   named *Training, by hand* appears, locked, and the note names it. Apply a
   class: the hand-made effect is replaced.

**Teardown.** Delete the character, the class and the proficiency you
created; clear `trainingView` from your user flags if you want the default
back.

## The printed groups as shortcuts on Stats

Built for the quick-select rows under the Weapons heading (MODEL, "Stats").
What a mock cannot prove: that the rows read the lists the importer wrote, that
a press lands in the class grant, and that every button is reachable from the
keyboard and says where it came from.

**Walked in part (2026-11-11, Assistant GM seat):** steps 2 and the press,
overlap and size-clause steps, and the header tooltips, on a classless
fixture whose first press creates its training effect. Not yet walked: the
absent state, the Judge's override, the player and observer seats, and
`other`.

**Fixtures** (kept; found by marker, built when none carries it):
- The world's own import: the weapons grid and the `weaponLists` document with
  its `options` table, read from the Judge's copy
  (docs/importer/MODEL.md, "The weapon lists"). A world whose import has not read
  the options table has none until the weapon-list step is run again: with the
  Rulebook and the Judges Journal connected,
  `acksExtras.importer.cookbookImportTables(["weaponProse"])` — the RAW
  document; naming the assembled `weaponLists` reads nothing. Read what is
  in with `(await import("/modules/acks-extras/scripts/lib/weapons.mjs")).weaponOptions().length`.
  The grid's sub-headers (`flags.acks-extras.weapon.block` on the minted
  weapons of the world's cookbook item pack) arrive only with the weapon items
  themselves: a world whose weapons import did not record the sub-header
  carries none, and the sub-header and mates tiers place nothing
  until the Weapons shelf is repaired
  (`acksExtras.importer.cookbookReimportShelf("Weapons", {ask: async () => true})`,
  the repair the Import Manager's *Reimport a shelf or a book* runs for
  the Weapons shelf). It is minutes long, past a page-script call's budget:
  start it and count again from a later call. Count them before reading a
  tier's placements.
  The absent state is made the way that walk makes it: unregister the
  `weaponLists` layers on this client only and put the very same documents back
  in a `finally`, so no import is retired.
- `character-sheet/training-shortcuts` — a `character` carrying a training
  effect stamped from a class whose grant is size and missile clauses, as in
  "Training on Stats". Before a step that needs a known grant, set it by
  `toggleTraining`/`toggleTrainingShortcut` (`classes/training.mjs`) or by
  rewriting the effect's `flags.acks-extras.weaponProf` change, and assert it
  at the step's start: the fixture keeps what the last walk left.

**Drive mechanics.** The rows are `panels.stats.training.shortcuts` from
`_prepareContext()` with the pencil armed (`rows[].buttons[]` carry `id`,
`state`, `count`, `tip`, `aria`). A press is the real click on the button, or
`toggleTrainingShortcut(actor, id, {create: true})`. The findings are
`optionFindings()` from the same file as `weaponOptions`; a header's tooltip is
its `data-tooltip-text`.

**Steps, GM seat** (the sheet open on Stats):
1. With the lists withdrawn on this client (above), press Edit. *Observable:*
   no row of buttons and no line in their place; each category header's
   tooltip is its label alone. The pills still toggle.
2. Put the lists back and re-render. *Observable:* one row per list
   that holds a group (narrow, broad, martial, Weapon Focus), each button
   labelled in the printed words; a count over each; the restricted level has
   no row and no combination option has a button.
3. Tab through the buttons, hover each, read its `aria-label`. *Observable:*
   every one takes keyboard focus; its tooltip names the list, the marker, the
   page and how many of its weapons the grant holds; `aria-pressed` is `true`,
   `mixed` or `false` with the face's icon and count agreeing; a button no
   weapon is placed on is `aria-disabled`, still takes focus, writes nothing
   when pressed and says why in its tooltip.
4. Press a narrow-list button. *Observable:* the effect's `weaponProf` is the
   canonical spelling of the old grant plus that option's weapons, its pills
   light, a dot appears where the class did not print it, the button reads
   `true`. Press it again: the grant returns to what it was and the dots go.
5. Press two buttons that hold one weapon in common, then press one of them.
   *Observable:* the shared weapon leaves the grant with it and the other
   button reads `mixed`.
6. Make the grant a size clause that covers some of a button's weapons and all
   the rest of that button's, then press the button off. *Observable:* the size
   clause is gone from the grant and the weapons it covered that the button
   does not hold are named one by one.
7. In the category arrangement, set the grant to the catch-all category by its
   header toggle. *Observable:* every weapon of it ticks; the buttons whose
   weapons are all inside it read `true`. Report any weapon of the catch-all
   that no miscellaneous option holds, and any option weapon outside it. Press a
   button holding part of it off: the category is rewritten into its remainder.
8. Hover each category header. *Observable:* the tooltip names the printed
   options that hold its weapons with their pages, and where options fall
   short says so. Open the book at each page it names: the findings are the
   categories no option holds whole and the weapons in no option, quoted as
   counts from `optionFindings()`.
9. Withdraw the page: register a Judge override of the options table.
   *Observable:* every tooltip says the Judge set it and shows no page.
10. Join as a Player seat that owns a character, then one that only observes.
    *Observable:* the owner's pencil arms the rows; the observer has no pencil
    and no row in the DOM.
11. Focus a pill (or a shortcut, or a bucket chip) and press it with Enter or
    Space. *Observable:* once the re-render lands, `document.activeElement`
    is the same control (same `data-action` and `data-slot`, `data-shortcut`
    or `data-bucket`) in the new DOM, not `<body>`. Scripted: `el.focus();
    el.click()` (a keyboard press is a click with `detail` 0), wait a beat for
    the render, read `document.activeElement.dataset`; for a sheet in a
    detached window read that window's `document`.

**Not provable offline:** that core's click dispatch, a real key press and
`focus()` on the live DOM agree with `tools/test-press-focus.mjs`'s mock, and that the rows follow a
type-size change at the largest setting.

**Teardown.** Put the fixture's grant back and the unregistered layers back;
leave the fixture.

## The official sheet (PDF)

**Fixtures.**
- Your own blank copy of the official fillable sheet, in both editions the
  publisher prints (colour and monochrome), and one printed or flattened
  sheet to be refused.
- A filled copy made from the blank by a scratch Node script: open the
  blank with the vendored `vendor/pdfjs/pdf.mjs` and call
  `fillForm(doc, values)` (`pdf/form.mjs`) with invented values. Read it back
  with `readForm` and compare before using it: a value that does not
  survive the round trip is a fixture fault, not a feature fault. Fill at
  least: a class the world holds, at a level; scores; saves that disagree
  with the class; a general proficiency twice (rank two) and one the world
  lacks; a feature and a language the world lacks; both coin boxes, one as a
  running tally (`40 - 10 = 30`); a backpack on the back, three lines in the
  backpack (one with a count), a sword in the main hand, a shield in the off
  hand, armour, a dagger at the belt, one hidden item; two weapon rows, one
  the world lacks, one with an initiative bonus; a spell the world holds and
  a ritual it lacks; ticks; one henchman slot naming no roster member; and
  the domain page: a name no world domain carries, one region tick, two
  structures (one written with a count, "Tower ×2"), two hex rows with
  revenue, peasant and urban families, a land line whose families are the
  peasant count, a line whose families are both counts together, one whose
  families match neither, an other-revenue row, tribute paid, a vassal row,
  and the location.
- The PDFs in a Data folder of the run's own, so the page can fetch them.
- For the player pass, a `character` the Player seat owns
  (`api.create("Actor", {…, ownership: {[playerId]: 3}})`).
- No sheet on the shelf: no journal stamped `flags.acks-extras.shelf.book`
  `"sheet"`, and no `acks-extras-books/sheet.pdf` under the Data directory.
  Staging writes that file and Foundry offers no delete, so the run removes it
  from disk by that path at teardown.
- A GM-level seat no other client holds. Joining a seat another session is
  driving puts two clients behind one user.

**Drive mechanics.**
- **A file input takes a real `File`**: fetch the PDF, wrap it in a `File`,
  add it to a `DataTransfer`, assign `input.files = dt.files` and dispatch
  `change` (bubbling). The window reads the file on `change`.
- **`foundry.utils` is a frozen module namespace.** Assigning
  `foundry.utils.saveDataToFile` fails silently in page code, and the real
  save then drops the PDF in the browser profile's Downloads folder. Catch
  the download where core clicks it instead: give
  `HTMLAnchorElement.prototype` its own `dispatchEvent` that keeps a click on
  an anchor whose `download` ends `.pdf` (fetch its `href` at once — core
  revokes it after 100 ms) and passes every other event through; delete the
  override after the export. Upload the bytes to the run's Data folder with
  `FilePicker.implementation.upload` and read them back in Node with
  `readForm`.
- **The window menu entry** is reachable as
  `sheet._headerControlContextEntries()`. The real gesture is the sheet's
  `toggleControls` button and then the context item.
- The window's id is `acks-extras-sheetpdf-<actor id>`, or `-new` for a new
  character. The new-character window keeps that id after an import, and a
  new-character window opened while it is still open is `-new-2`.
- **Arm a console and toast recorder before the import.** An import that
  lands and then throws shows a complete report; only the error toast and
  the missing done notice tell the two apart.
- The import and export take seconds on the colour form. Poll for the
  report or the captured download with a bound of minutes, not a fixed
  sleep.
- **The importer's api arrives after `ready`** (5–17 s on this world): poll
  `acksExtras.importer` before reading `bookOpen("sheet")`. The shelf
  registers at join without a fetch, so `bookOpen("sheet")` is true as soon as
  the api is there, on a GM seat and on a Player seat the Judge shared the
  sheet with. The file itself is fetched by `bookBytes("sheet")`, which Export
  calls on press.
- **Your Books' row controls are file-system pickers** on localhost and
  cannot be scripted. The shelf band's `input[data-shelf-bulk]` (GM) and the
  local band's `input[data-bulk]` take Files as above and match the sheet by
  its filename. A refusal is written on the row (`[data-status="sheet"]`),
  not raised as a toast.
- The window's state is `await app._prepareContext({})`: `sheetOpen`,
  `cannotExport`, `sheetNote`.
- **The domain page needs the domain sub-type registered**:
  `game.documentTypes.Actor.includes("acks-extras.domain")`. A world launched
  before the type arrived keeps the page in the notes, and the preview says
  so; relaunch it first (ask whoever is seated).
- A domain the import makes is the report's link: `report.domain.uuid` on the
  window's `_prepareContext`. Track it by that uuid the moment the import
  resolves.

**Steps** (an Assistant GM seat unless named).
1. Press *Import sheet* in the Actors directory. *Observable:* the window
   opens on a new character; there is no Export section yet.
2. Pick the flattened PDF. *Observable:* the error names the file and 0% of
   the fields; Import stays disabled.
3. Pick the filled copy. *Observable:* the preview names the class and
   level, counts what the world holds per list, offers the henchmen box, and
   reads *A new domain:* with the page's name beside a ticked domain box.
   Tick the henchmen box and press Import.
4. Read the report and the character. *Observable:* the class is bound at
   the level; the class's saves and attack throw are checks with *Keep*; the
   unknown names are under *Not found*. The sword is in the main hand, the
   shield in the off hand, the armour on the body, and the backpack on the
   back holds its three lines with their counts. The dagger is carried, not
   drawn, and no AC check appears. The coin rows hold each box's count. The
   character's notes carry one block and no domain table. The henchman is
   created and on the roster. `recordedFields(actor)` (`pdf/export.mjs`)
   returns every filled box under its dotted key, and the flag's `unmatched`
   lists the four unknown names. One chat message lists what was added. The
   done notice names the character, and no error is raised; the preview now
   reads *Writes to* the character and counts the henchman on the roster.
4a. With that window open, press *Import sheet* again. *Observable:* a second
    window opens as `-new-2` beside the first, which keeps its report. The
    character's own *Official sheet (PDF)* brings the first forward.
4b. Open the domain from the report's Domain link. *Observable:* the
    domain's ruler is the character; the region is its classification; the
    counted structure has that count and its capacity per unit; each hex row
    carries its number, land value and families; one unnamed settlement
    holds the urban families; the land line is a peasant rate, the
    both-counts line a rate on both sides, and the unmatched line is unset;
    the other revenue, tribute paid and the vassal row are there. Its notes
    carry one block with the location and the revenue by hex. The report's
    checks list, under the domain's name, the unmatched line (not written)
    and tribute paid with no liege.
5. Pick the same file again and import. *Observable:* nothing is added, no
   check says an item is not worn there, the notes still hold one block,
   and `importedAt` moved. The report reads the domain *updated*; it gains no
   row and its notes still hold one block.
5a. Untick the domain box and import again. *Observable:* the report says
    the page was kept in the character's notes, which now carry the domain
    tables; the domain is unchanged, and the record still names it.
6. Delete one packed item, add an Active Effect raising STR by 1, and import
   again. *Observable:* the deleted item lands again in the backpack; STR is
   a check carrying the effect mark and no Keep, and the stored STR is
   unchanged.
7. Press *Keep* on a save check. *Observable:* the row reads *Kept* and the
   stored save holds the sheet's value.
8. With no sheet open anywhere, read the Export section. *Observable:*
   Export is disabled and the note says the sheet is not open on this seat.
   *Your Books* opens the Books tab of Manage Imports, whose sheet row says connecting lets
   the official-sheet window export into it.
9. Give the shelf band's input the printed copy. *Observable:* the row says
   the file is not the fillable sheet (0% of its fields); no journal and no
   file on the server.
10. Give it the monochrome blank. *Observable:* a journal named for the sheet
    in *Your Books*, ownership default Observer, its page at
    `acks-extras-books/sheet.pdf` (the file's size equals the blank's); the
    book row reads open, from the server; the official-sheet window
    re-rendered with Export enabled.
11. Press Export; capture the download. *Observable:* the note says it was
    written and counts the items listed under Backpack. Read back in Node,
    the file is the form. It carries the ticks, the weapon's initiative, the
    dagger at the belt, the hidden item under hidden, and the unknown
    proficiency, feature, language and ritual in their boxes. Its domain page
    is the domain's: the counted structure as "name ×count", the hex numbers
    with the record's revenue beside them, each written line as rate,
    families and total, the vassal, and the location from the record. Change
    a land value on the domain and export again: the page shows the new
    figure.
12. Shrink the window to about 320 px tall. *Observable:* the body scrolls,
    the footer's Import stays in view, and every input has a label.
13. As the Player seat: the owned character's window menu carries *Official
    sheet (PDF)*, and the Actors directory has no *Import sheet*. The sheet
    is registered at join with no `.pdf` request. Import the filled copy. *Observable:*
    there is no henchmen box, and the henchman goes to the notes. The
    preview's domain row says the page is kept in the notes and there is no
    domain box; the domain is unchanged. Export works from the server's
    sheet, and its domain page is the one this import read; the sheet's file
    was fetched once, at that press, and not at join.
14. As GM, set the sheet journal's default ownership to None, then join a
    fresh Player seat. *Observable:* the sheet is not registered there, no
    `.pdf` request was made, and Export is disabled. Give the local band's input the colour blank. *Observable:*
    the window re-renders with Export enabled, and the export reads back as
    the form holding the character.

**Teardown.** Sweep by the run's ledger: the imported character, the
henchman it created, the domain it created, the player's character, the
sheet's shelf journal
(tracked by the id read back once it appears), and every chat message the
imports posted (found by speaker, tracked by id). Remove
`acks-extras-books/sheet.pdf` from the Data directory by that path. Delete
the run's Data folder; check the browser profile's Downloads folder for a
stray export.

## The roll modifiers on Stats

Walked by `tools/live/typed-modifiers.mjs`, with the light rows beside them.

**Fixtures.** `character-sheet/surprise-mod` (`flags.world.fixture`): a
`character` with `system.surprise.avoidsurprise` stored at 0 and one Active
Effect, mode `ADD`, value 2 on `system.surprise.avoidsurprise`
(`ActiveEffect.create` on the actor). Build it when no document carries the
marker; assert both at the start of the step, since a kept copy may have had
its stored value edited.

**Steps.**
1. Open the sheet on the Stats tab and read the throw group.
2. Read the Avoid Surprise input's value, class and tooltip, and the note
   beside its label.
3. Hover the note and read its tooltip.
4. Switch to Rolls and read the Avoid Surprise row.
5. Read Surprise Others and Initiative on Stats: each has a note beside the
   label.

**Observable.** The throw group lists the targets, then a *Roll modifiers*
subhead holding the save modifier, initiative, Surprise Others and Avoid
Surprise. The Avoid Surprise input reads 0, wears `is-overridden` and its
tooltip names 2. The note beside its label reads +2 and its tooltip gives the
stored value, the effects' share and the total. Rolls shows +2 on the same
row. Surprise Others reads +0 with the tooltip that names no effect;
Initiative's note is the Rolls figure.

**Teardown.** None for the kept fixture; a first-run copy is swept by the
ledger.

## Summons from a Player seat

Built for the cast menu's summoning rows, the Magic tab's standing count and
*Dismiss*, and the card a cast's end posts (MODEL, "Summons go through spells";
magic MODEL, "A cast's end"). A mock cannot prove that the cell's rows turn
from *Cast* to *Dismiss* as real tokens appear and go, that the clock step
reaches the one GM window and posts one card a real Player can see and press,
or that a menu pick runs the spell's own cast. The cast's prompt, copies,
cancels and refusals are the magic recipe's ("Casting a summoning spell").

**Fixtures** (kept; found by marker with `api.fixture`, built when none
carries it):
- `summons/summoner` — a `character` actor owned by the Player seat (OWNER)
  and by nobody else but the GM, spells enabled.
- `summons/spell-named` and `summons/spell-open` — `spell` items on the
  summoner (built with `{parent: <summoner uuid>}`). Each run rewrites their
  flags: the named one carries one summon row (`ref` the spike source's uuid,
  `amount` 2) and an invented one-minute fixed duration; the open one a summon
  row with no `ref` and no duration, so it picks from a shelf and its record
  never ends.
- `summons/spike-source` — a `monster` actor with `ownership.default` 0 that
  the Player seat holds Observer on, the named spell's creature. A cast summons
  only what the casting seat may observe, and `api.fixture` returns a kept
  document unchanged, so the fixtures step writes
  `ownership.<Player's user id>` 2 from the Judge seat (the id is read from the
  Player seat, never stored in a file), reads it back on the Player seat and
  asserts it before any cast.
- `summons/scene` — a scene the Player seat VIEWS (`scene.view()`; it need not
  be active, since the relay accepts a scene its sender is viewing or can
  observe), with the summoner's token `summons/summoner-token` on it.
- The Player user's own `permissions.TOKEN_CREATE`, which other sessions drive
  as a seat, so the run neither assumes a value nor leaves one. At the start it
  reads the key from the user's `_source.permissions` on the GM seat (`true`,
  `false` or no key), prints it and keeps it. Steps 1 to 9 need the Player
  seat to read `game.user.can("TOKEN_CREATE")` false: where it already does,
  nothing is written, and where the key stands at `true` (a stopped run leaves
  it so) or the world's role table grants Players the permission, the run writes
  the key `false` explicitly, which Foundry reads ahead of the table, and
  asserts `can` false on the Player seat before step 1.
  Step 10 sets it `true`. A `finally` at the end of the run puts back exactly
  the starting value: a key that was set is written back as it was, and a key
  that was absent is deleted with `new foundry.data.operators.ForcedDeletion()`
  (the `-=` form), and the run reads back no key in `_source.permissions` on
  both seats. A run stopped before its `finally` is found by the printed
  starting value in its log.
- `summons/stranger` — a `character` the Player seat observes and does not own,
  for step 9.
- `summons/bindable` — an unlinked token of `summons/spike-source` on the scene,
  owned by the Player through its delta, for step 8.

`tools/live/character-sheet-summons.mjs` walks steps 1–9 on the GM and Player
seats, after a reload of each seat under a boot recorder.

**Drive mechanics (learned live).**
- A paused world refuses a player's summons ("The game is paused."), so the
  world is unpaused for the walk and paused again after it.
- A Player seat with no assigned character opens its User Configuration window
  on join, and that window and the character sheet stand over the map: close
  every framed window before placing, or the clicks land on them.
- Pan the scene's middle to the viewport's middle immediately before reading
  the click points (`canvas.clientCoordinatesFromCanvas`), and check that
  `document.elementFromPoint` at each is the canvas: a controlled token or a
  restored view position moves the view between viewing the scene and placing.
- The clicks are real CDP `Input.dispatchMouseEvent` presses on the seat's own
  page, the pointer moved there first so the preview follows it.
- Move the seat's real pointer to the middle of its viewport before reading
  click points. While previews are being placed, core pans toward any edge the
  pointer sits within 50 px of, and each pan replays the last pointer position.
  A pointer left at the page's corner (where a reload leaves it) runs the view
  to its clamp, off the scene, and no point maps inside it.
- The clock is moved from the GM seat (`game.time.advance`), forward only: the
  cast-end watch ignores a backward step, and the walk leaves the world clock
  62 seconds on. The card is read by its `castEnded` flag's `castId`, never by
  its text.
- The card's *Dismiss* is drawn for an owner of the caster, so the Player seat
  and the GM seat both draw it and it is pressed in the Player seat's rendered
  chat log; the confirmation is answered by its Yes button.

At the start the summoner has no summons on the scene; a leftover token is a
past run's, read by its `summon` record and removed through *Dismiss all*
before the walk is run again. A bindable token a stopped run left bound is
released at the start.

**Steps, from the Player seat** (a real Player user, the sheet open on the
summoner, the Tokens layer active):
1. Character sheet → cast cell (the first cell of the second right-rail column). *Observable:* the menu offers *Cast <spell>*
   for both summoning spells, and neither *Summon…* nor any *Dismiss*.
2. Pick *Cast* for the named spell. *Observable:* the cast dialog's Summon band
   offers the spell's one creature with the count opening on 2. Press Cast in
   the dialog and click twice on the map: two tokens of one cast, each record naming the spell; the spell's
   cast count is 1; one caster record carries that cast id, not stamped
   `ended`, with the one-minute duration. The cell now offers
   *Dismiss <named spell> (2)* and no *Cast* for it, and still *Cast* for the
   open spell.
3. Character sheet → Magic tab. *Observable:* the named spell's row reads
   "2 standing" with a tooltip, and carries a *Dismiss* button named by its
   `aria-label`; the open spell's row reads "0 standing", tooltipped, and has no
   *Dismiss*.
4. Cast cell → *Cast* for the open spell: the dialog's Summon band is a drop
   zone with Cast disabled. Drop a creature from a shelf the Player can open
   on it (a real `drop` carrying the Actor's uuid), press Cast, place one.
   *Observable:* a third token of a second cast
   naming the open spell; its caster record has no duration. The cell offers
   both spells' *Dismiss*, *Dismiss all summons*, and no *Cast*.
5. From the GM seat, move the clock forward past the minute. *Observable:* one
   card, whispered to the Player and to the GM, for the named cast; that
   cast's record is stamped `ended`; no card for the open cast. A further step
   of the clock posts no second card. All three tokens still stand.
6. On the Player seat, the card is visible and draws *Dismiss*: the named
   spell's row ends with its creatures standing and the Player owns the caster
   (a creature that turned hostile at its end is the one the Judge alone
   dismisses; the magic recipe's step 11 walks that card). On the Player seat
   press the card's *Dismiss* and answer No. *Observable:* nothing is removed.
   Press it again and answer Yes.
   *Observable:* the named cast's two tokens are gone and the open cast's one
   stands.
7. Magic tab → the open spell's *Dismiss*, answer Yes. *Observable:* no summons
   stand; the cell offers both *Cast*s again.
8. Control the bindable token alone. *Observable:* the cast cell offers no
   *Bind*. From the GM seat set the token's `summonedBy` to the summoner's uuid
   (a creature bound before binding by hand was retired). *Observable:* the
   cell offers *Release* and no *Dismiss*; *Release* lets it go.
9. *Observable:* on the Player seat, `summons/stranger` has no cast menu and offers neither
   *Cast* nor *Summon…*, and `acksExtras.lib.summons.placeSummons` called on it
   directly resolves `{ok: false, reason: "notOwner"}` before any click, with
   nothing made; on the GM seat, the summoner's cast menu offers *Summon…* beside
   both *Cast*s.
10. The grant opens the bare summon. From the GM seat set the Player user's
   `permissions.TOKEN_CREATE` to `true`, and read it back on the Player seat.
   *Observable:* the Player's cast menu on the summoner now offers *Summon…*;
   `placeSummons` with no `spellId` and `spike-source` resolves `ok` and one
   token stands, its record naming no spell; the source reads OBSERVER for the
   Player, as the fixtures step asserted (the grant lifts the spell
   requirement and no other check: a source the Player cannot observe is still
   refused `unreadable`); on
   `summons/stranger` the menu and `placeSummons` are unchanged. Put the grant
   back to the starting value the fixtures bullet kept (the `finally` does it
   for a step that throws), read it back on the Player seat, and remove the
   token by its ledger entry; the grant is the one thing this step changes
   outside the ledger.

Not walked here: that a summoned token behaves as its Player's (moved, its
sheet edited, its hit points updated from the Player seat). The magic recipe's
walk asserts the Player owns each token; the edit itself is checked by hand.

Both seats' boot recorders, attached before Foundry's scripts, report no
console or uncaught error from `init` to the walk's end.

**Teardown.** The eight fixtures are kept. Delete only what the run made, by
its own ledger (`api.track` each, `gm.sweepTracked({only})`): the tokens the
casts placed, the caster records, the cards the casts and the cast's end
posted, and a "Summoned" world copy where none stood for that source before the
run. Never sweep the "Summoned" folder by name. Quote the sweep's result.

## Adding a proficiency by hand, from a Player seat

Built for the Abilities tab's *Class proficiency* and *General proficiency*
buttons (MODEL, "Abilities"). What a mock cannot prove: that a Player can read
the library the picker lists, and that the copy lands in the list whose button
was pressed.

**Fixtures** (kept; found by marker, built when none carries it):
- `character-sheet/hand-proficiency` — a `character` owned by the Player seat,
  bound to an imported class whose own list holds at least one proficiency
  (`api.fixture("character-sheet/hand-proficiency", "Actor", {...})`, then,
  from the GM seat, `acksExtras.classes.applyClass(actor, cls, {level: 1,
  confirm: false})` with the first class in `classItems()` for which
  `proficiencyOptions(actor, "class", cls)` is non-empty). A kept copy carries whatever past runs
  added: read the count of the picked proficiency at the start of a step and
  assert the count after it, never an absolute.
- `character-sheet/hand-proficiency-bare` — a `character` owned by the Player
  seat with no class bound, for step 4.

**Steps, from the Player seat** (a real Player user, the sheet open on the
Abilities tab):
1. *Class proficiency*. *Observable:* a window titled for a class proficiency
   opens listing the class's own proficiencies; every control in it takes
   focus from the keyboard. Pick one, press *Add*. The row appears under the
   class group and `system.proficiencytype` of the new item reads `class`, even
   where the definition is imported as general.
2. *General proficiency*, pick one, *Add*. *Observable:* the row is under the
   general group; `system.proficiencytype` reads `general`.
3. *General proficiency* again, pick the same one. *Observable:* a second copy
   appears; nothing is silently dropped. Close the window with no pick:
   nothing is made.
4. On the bare fixture, *Class proficiency*. *Observable:* no window; a blank
   ability of type `class` is made and its sheet opens, and it files under the
   class group.
5. Back on the first fixture, *Class proficiency* then *Blank*. *Observable:*
   the same blank class ability and sheet. Change its Proficiency Type on the
   Details tab to General: the row moves to the general group.
6. Hover each of the two buttons. *Observable:* the tooltip says where the pick
   comes from.

**Not provable offline:** whether a Player seat can open the library the lists
are read from. If step 1 offers nothing to a Player where the GM sees a list,
the library's permissions are the finding; the button then falls through to a
blank, which is the documented behaviour.

**Teardown.** Delete the copies the run made by their uuids (`api.track` each
as the item id is read back); the fixtures stay.

**Walk:** `tools/live/character-sheet-add-proficiency.mjs` drives steps 1–5
and checks that each button carries a tooltip; step 5's type change and
step 6's hover are by hand. It finds the new window as the `DialogV2`
instance that was not open before the click, and reads a step's copy count
by the name the previous pick made, since a kept fixture already holds
earlier runs' copies.

## An Adventuring row is the better of two figures

Built for the Rolls tab's *Adventuring* group (MODEL, "Rolls"; DECISIONS
2026-11-11). What a mock cannot prove: that the row, the skill's own sheet and
the posted card agree, that the figure's tooltip is on the live row, and that a
Player's secret throw is still posted blind when it rolls against a figure the
actor does not store.

**Fixtures** (kept; found by marker, built when none carries it):
- `character-sheet/adventuring-climb` — a `character` owned by the Player seat,
  bound to the imported Thief class at level 3 (`applyClass`, `level: 3`),
  holding the Adventuring proficiency (`grantAdventuring`) and the library's
  Searching, Listening and Trapbreaking skills (`grantAbility` with
  `def.skill.<name>`), its `system.adventuring` set high (every key above any
  skill's throw at level 3). The walk asserts that shape first: a step that
  needs a skill throw better than the stored figure cannot fail without it.

**Steps, from the GM seat and then the Player seat** (the sheet on Rolls):
1. *Adventuring*. *Observable:* Searching, Listening and Trapbreaking each read
   the figure the skill's own sheet reads (the methodical throw; Listening's one
   throw), not the stored one; Climbing and Dungeonbashing read the stored
   figure. Each figure's tooltip names the figure, the skill and the stored
   figure; the row names the skill under its label; no `title` attribute.
2. *Proficiencies & powers*. *Observable:* the Searching skill's hasty throw is
   one row; its methodical throw, and the Listening skill, are not listed.
3. Press Trapbreaking, then Climbing (the skip-dialog key held). *Observable:*
   one public card each; Trapbreaking's printed target is the skill's figure,
   Climbing's the stored one.
4. Press Searching, then Listening. *Observable:* from the GM seat one card
   whispered to that Judge; from the Player seat one card blind to the Judges,
   no roll attached, and the GM seat's own client hears it with the skill's
   figure on it.

**Teardown.** Delete the cards the run posted by their uuids (the walk tracks
each as it reads it back); the fixture stays.

**Walk:** `tools/live/character-sheet-adventuring.mjs` drives steps 1-4 on both
seats. A Player's blind card is checked on the Player seat for its audience and
for carrying no roll, and its figure is read where a Judge hears it. Every
tab's panel is in the sheet's DOM, and the Abilities tab lists each ability's
throws, so a row count is taken inside `section[data-tab="rolls"]`.

## The ring place's capacity badge, imported and absent

Unwalked.

**Fixtures.** A disposable `character` (`api.create`, tracked) with three
magic items worn at the ring place: an `item` carrying
`flags["acks-extras"].gear` `{slots: ["ring"], wornAt: "ring"}` and
`flags["acks-extras"].markets.magic` true, three times; and one plain item
worn at the head place, `{slots: ["head"], wornAt: "head"}`. The `wearSlots`
document's `ringCapacity` table, in the world layer once the Rules tables
import has run for the `wearSlots` document (the import manager's Rebuild
tab, Tables group). "Absent" is a Judge's override written through the
Ruledata Browser's `setOverride` with the `capacity` field blank, never an
edit of the imported layer; an override the run did not write fails the step
by name.

**Steps.**
1. Run the import for `wearSlots` with the Judge's Judges Journal connected.
   *Observable:* `acksExtras.lib.vocab.slotCapacity("ring")` is a whole number
   above zero and `slotCapacitySource("ring")` is `{state: "page"}` with a
   page.
2. Open the character sheet, Equipment tab, and read the ring place's badge.
   *Observable:* the badge reads the used count against that figure, and
   hovering it gives the two counts and the page read. The place is tinted
   exactly when the count of magic rings is above the figure; add and remove
   a ring until it flips both ways.
3. Open one of the rings' item sheet and read the slot row's note.
   *Observable:* it names the ring place with the same figure and the same page.
4. Override `ringCapacity.capacity` with an invented figure through the
   Ruledata Browser. *Observable:* the badge and the item sheet's note follow
   it, and both say the Judge set it in place of a page.
5. Override the field blank (the table absent). *Observable:* the badge shows
   the used count and a slash with nothing after it; hovering it names JJ and
   Treasure Tome pages and no figure; the place is not tinted whatever it
   holds; the item sheet's slot row shows no capacity note; the console is
   clean.
6. Read the head place's badge. *Observable:* unchanged by steps 4 and 5.

**Teardown.** Remove the override through the Ruledata Browser by the key the
run wrote; delete the character by its uuid.

## A field an effect changes

**Fixtures.** A disposable `character` with `system.ac.mod` and
`system.surprise.avoidsurprise` at 0, carrying one Active Effect that ADDs 1
to both paths (`ActiveEffect.create` on the actor with two `changes` rows,
mode `ADD`).

**Steps.**
1. Render the sheet and read the Stats tab's AC-modifier and Avoid Surprise
   inputs.
2. Edit an UNRELATED field — HP current — and let the sheet submit; repeat
   once more.
3. Read `actor._source.system.ac.mod` and `actor.system.ac.mod` after each
   submit.
4. Edit the AC-modifier input itself to 3 and submit.

**Observable.** Both inputs show 0 with the effect in force, wear the
`is-overridden` class, and their tooltip names 1. After step 2 the stored
value is still 0 and the prepared value still 1 — before the fix each submit
wrote the prepared value back as the base, so the pair read 1/2 then 2/3, the
climb the field report described. After step 4 the stored value is 3 and the
prepared value 4: the field still writes what was typed.

**Teardown.** Delete the character by its uuid; the effect goes with it.

**The tooltips' lines.** The Armor Class rows' and the save modifier's
tooltips name each effect that moves the figure on a line of its own. That
is walked in docs/lib/TESTING.md, "The system's condition effects carry their
figures", step 11, on the fixture `lib/core-cond-pc`.
## The cast column

Built for the casters' second right-rail column (MODEL, "The cast column"): its
entry and its menu, the five trackers, and the party cell it relieved. A mock
cannot prove that the column is drawn beside the right rail without moving the
portrait, that the cast menu opens toward the prose and over nothing it cuts
off, that a tracker's fill runs down on the world clock, or that a character
marching in a formation on the scene still reaches *Cast* and *Dismiss*.

**Fixtures** (kept; found by marker with `api.fixture`, built when none carries
it):
- `cast-cell/caster` — a `character` the Player seat OWNS, holding a `spell`
  item at level 1 that is no summoning spell (`cast-cell/spell-plain`), and one
  at level 2 carrying a summon row (`cast-cell/spell-summon`, built as
  `summons/spell-named` is).
- `cast-cell/fighter` — a `character` with no spell item and no cast record,
  owned by the Player seat.
- `cast-cell/scene` — a scene the Player seat views, holding a token of the
  caster and of the fighter.
- `cast-cell/formation` — a formation holding the caster, whose party token
  is on `cast-cell/scene`.
- Cast records, made by the run and tracked: an Active Effect on the caster
  marked `flags["acks-extras"].spellEffect` `{spellUuid, castId, casterUuid,
  role: "caster"}` with `duration: {value: 10, units: "minutes"}` and
  `start: {time: game.time.worldTime}`; six of them for step 5, each with its
  own `castId`, created one after another.

**Steps, from the Player seat** (a real Player user):
1. Open the fighter's sheet. *Observable:* two rails around the portrait and
   no column of cast cells; the art row's width and the portrait's place are
   what they were.
2. Open the caster's sheet (no formation yet). *Observable:* a second column of
   six cells beside the right rail, the same cell size and gap, its height the
   portrait's; the top cell wears the wand glyph and its tooltip names the
   cast menu; the five below are dashed pads, each tooltipped "No active
   cast". The prose column is narrower by the column's width and nothing
   overflows. Fold the card: the column is still there.
3. Press the entry. *Observable:* a menu opens toward the prose with the plain
   spell's row first (*Level 1*), then the summoning spell's *Cast* (the
   level-2 spell), and neither *Summon…* nor any *Dismiss*. Pick the plain
   spell: its card posts and its casting is counted; with the system's skip
   key held on that click, no roll dialog shows.
4. Add one cast record. *Observable:* with no further action the first pad
   becomes a cell wearing the effect's image, filled to the top, its tooltip
   reading the spell's name and the time left; the others are pads. From the GM
   seat advance the clock by five minutes: the fill drops to about half without
   a reload and the tooltip's time follows. Press the cell: the Effects tab
   opens. Delete the record: the cell turns back to a pad.
5. Add five more records (six in all). *Observable:* the newest four show, the
   fifth cell reads `+2`, tooltipped with the count, and a press opens the
   Effects tab. Stamp the oldest record `ended`: the `+2` becomes `+1`.
6. Create the formation membership so the caster marches in the formation, its
   party token on the scene. *Observable:* the party cell is the marching-order
   glyph and opens the party sheet; the cast cell still opens the cast menu, and
   its *Cast* and, once a summoning stands, *Dismiss* for the summoning spell
   are reachable and work (the summoning cast's prompt is the magic recipe's).
   With no formation, the party cell's menu lists who stands on the scene,
   the roster and the Followers tab, and none of *Cast*, *Dismiss*, *Bind*,
   *Release* or *Summon…*.
7. Open the caster's sheet from a seat that observes and does not own it.
   *Observable:* the column and its trackers show, the entry is a dashed pad
   with no menu on a press, and a tracker's press still opens the Effects tab.
8. Raise the type size setting and reopen the caster's sheet. *Observable:* the
   column scales with the rails (cell size, gap, glyph) and its figures
   (`+n`) with the type. Tab to the entry and press Enter: the menu opens.
   Every cell of the column is named for a screen reader (its `aria-label`).

**Teardown.** The fixtures are kept. Delete only the cast records the run made,
by its own ledger (`api.track` each, `sweepTracked`), and the chat card the
plain spell's cast posted; quote the sweep's result. Return the world clock
only where the run advanced it and no peer's cast depends on it.

## Set down a pack from the Equipment tab

The pile itself (its actor, token, hooks and the
restoring of the slot) is walked in docs/location/TESTING.md, step 28; this
recipe walks the sheet's half: the control, the row and what the sheet shows.

**Fixtures.** Both are found by marker, built with `api.fixture(marker, kind,
data)`, and kept.
- `character-sheet/set-down-hero`: a `character` owned by the Player seat, its
  token on the active scene (`location/ground-scene`). It wears a Backpack on
  Back, annotated to declare a capacity, holding a Torch stack, a `money` row
  and a dagger. It also carries a Large Sack stowed (carried, not worn) and a
  locked box (a container with a lock in its flags). Its coin order receives
  into the Backpack (`setCoinOrder(actor, {receiveInto: containerStoreKey(id)})`).
- `character-sheet/set-down-npc`: a `character` owned by the Player seat with
  no token on any scene, carrying one container.
- `character-sheet/set-down-other`: a `character` the Player seat observes and
  does not own, carrying one container. It receives the Torches in step 4 and is
  looked at in step 8.
- `character-sheet/set-down-bystander`: a `character` owned by a second Player
  seat (not the one that owns `set-down-hero`), with a token on the active
  scene, carrying one worn container. Step 11 stands it at the pile and then
  moves its token away.

**Steps.**
1. As the Player, open `set-down-hero`'s sheet, Equipment tab, and note the
   Load figure. Press *Set down* in the Backpack's container header.
   *Observable:* the Load figure drops by the pack and its contents; the Back
   place reads empty; the Backpack is no longer under the worn places.
2. Read *Kept elsewhere*. *Observable:* a row "On the ground · Backpack"; an
   *At risk* tag in the warning tone whose tooltip says what the tag means here;
   the row's line gives the item count, and its tooltip lists the goods as
   "name ×qty" joined by " · " (the Backpack, the Torches, the dagger and the
   coin row); the controls are the fold toggle, *Pick up* (tooltip "Pick
   everything up, back to Back") and *Open* (a seat that observes the pile has it,
   as step 13 walks), and no *Deposit* and no *Pin*. Hover the Load figure: its tooltip names the
   Backpack as set down. Open the coin order: the pile is offered in
   neither the receive-into select nor, while it holds no coin of the
   character's, the pay-from select (the hero's coin lies in it, so pay-from may
   name it; record what it shows).
3. Run item loss on the character and open the loadout. *Observable:* neither
   lists the Torches or the dagger.
4. As the Judge, move the Torch stack out of the pile to `set-down-other`
   (the pile's sheet, Storage tab, or `acksExtras.lib.storage.retrieve(pile,
   other, [{id}])`; note which). *Observable:* the Player's row count and its
   tooltip lose the Torches without a reload.
5. As the Player, press *Pick up*. *Observable:* the Backpack is back on Back,
   the Torches gone from it (they are the other character's), the dagger and
   coin inside; the coin order's receive select names the Backpack's new id;
   a moment later the pile and its token are deleted and the row disappears
   without a refresh.
6. Set the Large Sack and the locked box down in turn, then pick each up.
   *Observable:* the Sack comes back under *Stowed*, not on a worn slot; the
   box comes back still locked. Each press offers *Set down* only on a
   top-level container: put the Sack inside the Backpack first and its own
   header, now nested, shows no control.
7. Open `set-down-npc`'s sheet as the Player and press *Set down* on a
   container there. *Observable:* the refusal `notOnMap`, nothing created. As
   the Judge, the same press warns once and makes a pile with no token that the
   row still lists and *Pick up* still restores.
8. As the Player, open `set-down-other`'s sheet. *Observable:* its container
   shows no *Set down*. Not walked here: an unlinked token's own actor sheet (no
   fixture makes one); `tools/test-equipment-tab.mjs` holds it offline.
9. Set the Backpack down again, then open `set-down-hero` on the system
   sheet, Storage tab, and press *Take everything* on the pile's row. *Observable:* the pack is
   back on Back exactly as in step 5.
10. Raise the type size setting and reopen the sheet with a pile listed.
    *Observable:* the row, the tag and the controls scale with it; Tab reaches
    *Pick up* and each container header control, each named for a screen reader
    (`aria-label`).

11. *A bystander takes from the pile, from the sheet.* Set the Backpack down
    again as `set-down-hero`. Move `set-down-bystander`'s token onto the pile's
    token with the bystander's sheet already open, as the bystander's Player
    seat, on its Equipment tab, *Kept elsewhere*. The row appears without
    reopening the sheet: the move redraws it.
    *Observable:* a row "On the ground · Hero's Backpack" with an *At risk*
    tag whose tooltip says anyone standing at it can take from it, the line
    "<n> item(s) · you are standing at it", whose tooltip lists the goods, and
    no *Pick up*, no *Deposit* and no *Pin*, and *Open* (step 13). The Load tooltip does not
    name the Backpack. Press the row's toggle ("Show what is in the pile").
    *Observable:* the toggle's `aria-expanded` is `true`; a line for the
    Backpack, the Torches ("×<n>") and the dagger, the last two marked "in
    Backpack", each with a *Take* button, and the Torch line a number box.
    Type 2 in the Torch box and press *Take*. *Observable:* no Judge action and no
    refusal notification; two Torches are on the bystander, loose under
    *Carried*, with no `flags["acks-extras"].storage`; the pile keeps the rest,
    stamped to the hero; the Torch line now reads two fewer without a reload, and
    so does the hero's *Kept elsewhere* row.
    Press *Take* on the dagger with the box left blank on the Torches.
    *Observable:* the dagger comes whole. Move the bystander's token well off
    the pile, leaving the sheet open. *Observable:* the row is gone without
    reopening the sheet. Move the token back. *Observable:* the row returns;
    unfold it and press *Take* on the
    Backpack's own line. *Observable:* the Backpack is on the bystander,
    `flags["acks-extras"].setDown` is gone, the taken Backpack lists loose under
    *Carried* (its `gear.wornAt` is empty and it is not equipped, though it was
    worn on Back when set down), and the bystander's own worn container is
    still on Back; the hero has no Backpack. Two packs on Back is the failure
    this step exists to catch. The Backpack carries what is still in it (the
    other Torches and the coin arrive inside it on the bystander), so the pile is
    empty now: a moment later the pile and its token are deleted and the row
    disappears from both sheets without a refresh.
    *Fallback if the sheet's control cannot be driven:*
    `acksExtras.lib.storage.retrieve(pile, bystander, [{id}])` as the bystander's
    seat answers `{ok: true}` for a row at the pile and
    `{ok: false, reason: "permission"}` away from it. Offline:
    `tools/test-location-ground.mjs` for the relay and
    `tools/test-equipment-tab.mjs` for the row and the handler.
12. *Take on the owner's row.* As the Player of `set-down-hero`, with the pile
    set down and the hero's token well away from it, open the sheet and unfold
    the row. *Observable:* *Pick up* is still on the row, and every line has a
    *Take* button (the owner's goods are theirs from anywhere). Type 2 in the
    Torch box and press *Take*. *Observable:* two Torches are loose under
    *Carried*; the pile keeps the rest; the row's count and the line update
    without a reload. Fold the row, then change another field on the sheet.
    *Observable:* the row stays folded; unfold it, type 3 in the Torch box and
    cause a redraw (toggle another place's fold, or a peer takes a row).
    *Observable:* the 3 is still in the box.
13. *Open needs OBSERVER on the pile.* The pile's own default is Observer, so
    every seat has it. As the Player of `set-down-hero`, read the pile's row,
    then the bystander's row as the bystander's Player. *Observable:* each row
    has an *Open* control and its name is a link. Press *Open*.
    *Observable:* the pile's own sheet renders with a *Storage* tab listing the
    rows the pile holds, with no *Deposit*, no *Hold goods*, no house lock and no
    *Open manager*; a *Take* shows only on a row stamped to that Player's
    character. As the Judge, open the same sheet. *Observable:* the same, with
    no *Deposit* either (a pile takes none). From the Judge's seat set the
    pile's default ownership to None for this step, then redraw the Player's
    sheet. *Observable:* the *Open* control is gone and the name reads as text,
    on both rows and on the system sheet's Storage tab; set it back to Observer.
14. *Keyboard and type size.* Raise the type size setting and reopen a sheet
    with a pile unfolded. *Observable:* lines, boxes and buttons scale with it.
    Tab reaches the toggle, each number box and each *Take*; a screen reader
    names them ("Take <item>, loose under Carried", "How many of <item> to take").

**Teardown.** The fixtures are kept. Delete the piles and tokens a run made by
its own ledger (`api.track` each pile's uuid from `setDown`'s result,
`sweepTracked`) and quote the sweep's result; return the Torches from `set-down-other` to the
hero, so the kept fixtures hold what step 1 expects. Offline: `tools/test-equipment-tab.mjs`.

## The Magic tab by list, and its cast gates

**UNRUN.** The walk `tools/live/character-sheet-magic-tab.mjs` has not been run: no live run was
open when it and this section were written. Every observable below is read from the code
(`tabs/magic.mjs`, `magic.hbs`, `spell-row.hbs`, `cast-capacity.mjs`, `cast-plan.mjs`,
`cast-gate.mjs`, `lib/patches/spell-use.mjs`) and its unit suites, and none has been seen on a
world. The first live run replaces this paragraph with what it found.

Built for the Magic tab's grouping by the list a class casts from, its hand pips under each
list's heading, the row gate that turns Cast off for a Player and warns a Judge, and the gate
claimant that holds the same line when a cast comes in by `item.use()` with the tab out of it.
A mock cannot prove that a Player's seat writes the pip, that the row and the claimant agree on
one real world, that the system's un-awaited `use()` reaches the claimant, or that a narrow
window keeps a gate line under its row. The decisions are in this feature's DECISIONS and the
magic feature's; this section says how to walk them. Offline: `tools/test-cast-gate.mjs`,
`tools/test-character-sheet.mjs`. Live: `tools/live/character-sheet-magic-tab.mjs`, the GM seat
and a Player seat together (`SEAT_GM`, `SEAT_PLAYER`).

**Fixtures** (kept, found by marker under `character-sheet/`; built by the GM seat with
`api.fixture` where none carries the marker; every name and figure is invented):
- `tab-class` — an `acks-extras.class` casting from two vancian lists: list one with two slots
  at level 1; list two with one slot at level 1 and one at level 2. Each list's key and label
  fold to one string, so a spell naming either matches it.
- `tab-hero` — a linked `character` the Player seat OWNS, bound to `tab-class` by
  `flags["acks-extras"].classes.uuid`, level 1, spells enabled, and its spells (each a marker
  built with `{parent: <hero uuid>}`): `tab-spell-one` (list one, level 1), `tab-spell-both`
  (list one at level 1 and list two at level 2), `tab-spell-off` (a list the class does not
  cast from) and `tab-spell-bare` (no list and no class string). None carries effect rows, so
  the cast window declines all four and the gate claimant takes them.
- `tab-stranger` — a `character` bound to the same class that the Player seat only OBSERVES,
  with `tab-stranger-spell` on list one.
- `tab-plain` — a `character` with no class bound, with `tab-plain-spell`.

Each run rewrites the shape a step needs, since `api.fixture` returns a kept document as it
stands: the Player's ownership (its id is read from the Player seat's page, never stored), the
class's `system.casting`, the binding, level 1, core's slot grid at 0, each spell's flag (the
old one unset first, so no stale key stays), `system.class` `""` (core fills it with a class
word on a new spell, which would draw a lists line on the spell that names no list; the field
never puts a spell off list), `system.cast` and the pools. The pools are
`flags["acks-extras"].classes.pools`; one is cleared by unsetting the key and set by writing
the object, and a step compares the stored object by content, since its key order is not fixed.

**Drive mechanics (read from the code; to confirm on the first run).**
- The Magic tab opens on the module's sheet with `sheet.render({force: true})` then
  `sheet.changeTab("magic", "primary")`; the panel is `section[data-tab="magic"]` and takes
  `.active`. A folded card has no tabs, so the walk unsets the user's `sheetFold` entry for the
  actor first.
- A write redraws the tab, so every element is looked up again after each press; the walk's
  `read` is one fresh read of the whole tab, polled until the figure it waits for has changed.
- Hooks the tab carries: a list's group `[data-list="<key>"]`, Other spells `[data-list-other]`,
  a level under either `[data-list-level="<n>"]`, a figure `[data-list-slots]` (a points list's
  `[data-list-points]`), a spell row `[data-item-id]` (with `[data-tradition]` under a list's
  heading only), its lists line `[data-spell-lists]`, its gate `[data-gate="offList"|"noSlot"]`.
  A level's rows are the SIBLINGS after its subhead up to the next `[data-list-level]`, not
  children of it.
- A spell on two lists is two rows with one `data-item-id`, so a selector by item id alone is
  ambiguous: the walk adds `[data-tradition="<key>"]` for a row under a list, and
  `:not([data-tradition])` for a row under Other spells or a level.
- A seat that owns the character gets `button[data-action="poolSlot"][data-tradition][data-slot][data-spent]`
  pips; any other seat gets plain `span`s. Cast is `button[data-action="spellCast"]`, `disabled`
  where the gate blocks.
- `item.use()` is not awaited by the system (`use()` starts `_useSpell` and returns), so a walk
  that wants the outcome polls for it: the cast count, the pools flag and the recorded warning.
  A negative outcome (a refusal) is read after the warning is seen and a further wait, with a
  counter on `updateActor` and `updateItem` showing nothing was written. A feature that must
  await a cast calls `item._useSpell(options)`, which the seam wraps and awaits
  (`lib/patches/spell-use.mjs`).
- A refusal or a warning is `ui.notifications.warn(<lang text>)` on the seat that cast. The walk
  wraps `warn` on both seats and compares the text with the same lang key localized in that
  page, so no sentence is written into the walk. A refusal posts no chat card; every successful
  cast does, and those cards are the run's own leavings (Teardown).
- "Written from the Player's seat" is read from the `userId` argument of `updateActor` /
  `updateItem` on that seat's page, compared with `game.user.id` in the page.

**Steps** (the walk's section numbers; the Judge's seat unless a step says Player):
1. **The tab by list.** Shape: pools empty, counts 0. *Observable:* two groups in the class's
   order, headed by the list's label; list one has one level subhead (1) reading 0 / 2 with two
   pips, list two levels 1 and 2 each reading 0 / 1 with one pip; list one level 1 holds the
   list-one spell and the two-list spell, list two level 1 none and level 2 the two-list spell
   (rows carry their list's key as `data-tradition`); the two-list spell is two rows of one item
   id whose lists lines name their own list and level first and the other after; Other spells
   holds the off-list spell (its lists line naming the list it stands on) and the no-list spell
   (no lists line), neither carrying a tradition; no core slot-max input is drawn; the casting
   strip mounted on the sheet draws no `.acks-extras-classes-pip`, points pair or tradition row
   and keeps its rest control. The strip's power line depends on the power registry and is
   printed, not asserted.
2. **The figures say where they came from.** *Observable:* each slot figure carries a non-empty
   `data-tooltip-text` naming the class; each row's count field a non-empty one, the same text as
   its `aria-label`; each lists line a non-empty one; no element under the tab carries a `title`.
3. **A hand pip.** *Observable:* each pip is a `button` with a non-empty `aria-label` and none is
   spent; pressing an empty pip under list one level 1 is one write to the pools flag, the figure
   reads 1 / 2, the first pip reads spent (`data-spent`), the stored count is 1, and a spent pip's
   label differs from an empty one's; pressing the spent pip is a second write and reads 0 / 2.
4. **The owner's seat (Player).** The Player opens the hero. *Observable:* the same groups and
   figures, four pip buttons; a pip pressed there is one write to the pools flag authored by the
   Player's user, and the Judge's seat reads it. With both of list one's level 1 slots used
   (2 / 2): the list-one spell's row and the two-list spell's list-one row each carry
   `[data-gate="noSlot"]` whose visible text is the blocked sentence (the lang key
   `ACKS-MAGIC.cast.notice.blocked.noSlot`, localized in the page) with a `disabled` Cast; the
   two-list spell's list-two row has no gate and Cast on; the off-list row carries
   `[data-gate="offList"]` with the blocked offList sentence and a `disabled` Cast; the no-list
   row has no gate and Cast on; a gate is a `role="note"` and Cast keeps its `aria-label`.
5. **The gate holds off the tab too (Player).** *Observable:* `item.use()` on the list-one
   spell, its level full: one warning shown with the blocked sentence, no `updateActor` or
   `updateItem` for the hero seen by the Player's page over a settle of about two seconds, the
   count 0 and the pools unchanged; the same for the off-list spell with the offList sentence.
   Cast pressed on the two-list spell's list-TWO row: its count is 1, list two's level 2 slot is
   used (stored `{two: {s2: 1}}` beside list one's unchanged `{one: {s1: 2}}`), the figures read
   1 / 1 and 2 / 2, no warning, the item write and one pool write both authored by the Player.
   Cast on the no-list spell raises its count with no warning and no pool write. At the start
   the walk also asserts in the page that the cast window's claimant declines all four spells
   (`castSpellClaims`) and the gate takes them (`castGateClaims`).
6. **The Judge is warned, not stopped.** Shape: list one's level 1 full (stored 2). *Observable:*
   the list-one row carries the noSlot gate with the warning sentence (it ends "Casting anyway.",
   and is not the blocked one) and Cast on; the off-list row the offList warning and Cast on.
   Cast on the list-one row: the count is 1 and the warning shown once. **The pool holds at its
   maximum:** `adjustPool` stops at the level's maximum, so the stored spent count stays 2, the
   cast writes no pool, and the derived count and the figure read 2 / 2. Cast on the off-list
   spell: its count is 1, the offList warning shown once, no write to the pools. A give-back pip
   press on the full level then lowers the figure to 1 / 2 in one pool write, the stored count 1.
7. **Rest and Reset slots (Player).** Shape: pools `{one: {s1: 1}, two: {s2: 1}}`, counts one 2,
   both 1. *Observable:* the tab's own Rest (`button[data-action="rest"]`, not the strip's anchor)
   removes the pools flag (absent, not `{}`) in one write by the Player, leaves each count, and
   every figure reads 0. With pools `{one: {s1: 1}}` set again, Reset slots
   (`button[data-action="spellReset"]`) sets every spell's count to 0 through the items and writes
   no pools. The strip's rest anchor (`.acks-extras-classes-rest`, the control the system's sheet
   also carries) removes the pools flag as well.
8. **A seat that only observes.** The Player opens the stranger. *Observable:* the list group,
   its figure (1 / 2 with one slot spent) and two pips that are not buttons (the first spent), no
   `button[data-action="poolSlot"]` or points button anywhere on the tab, neither of the tab's own
   Rest and Reset slots buttons, and the stranger's spell under list one. The casting strip
   draws its rest anchor for a seat that owns the character, so the observer's strip has none.
   The walk prints whether the stranger's Cast is disabled and does not assert it.
9. **No class.** The Judge opens `tab-plain`. *Observable:* no `[data-list]`, no
   `[data-list-other]`, the typed `system.spells.1.max` input is there and enabled, the one spell's
   row has no gate and no lists line. Cast on it raises its count through the system with no
   warning and no pools write: the gate takes nothing where no class is bound.
10. **Narrow.** Shape: list one full. The Judge's sheet is set to the frame's floor width (the
    computed `min-width` of the window, 640px in `styles/lib-frame.css`). *Observable:* the
    window is at the floor; the scroller (`.acks-extras-frame__scroll`) and the tab have
    `scrollWidth <= clientWidth`; no spell row overflows; each gate line (the two noSlot rows and
    the off-list row) sits below the rest of its row and spans it. The width is set back after.

At the end the walk reads that neither seat's recorder, attached after `ready`, saw a console
error; the load itself is not covered by it.

**Not walked.**
- The system's own sheet keeping its strip pips and a rest there: the injector draws them on a
  sheet this module does not own, which a second sheet class on the same fixture would show.
- A declared cast resolving through its stored list, and a cast of a spell WITH effect rows
  spending the pressed list's slot through the cast window. The magic kit's `P.cast` sends no
  `tradition`, so reaching a list's slot through the window needs the kit extended first; the
  cast window's own recipe (the magic TESTING) walks the window.
- A points list's `[data-list-points]` pair (the fixtures cast from slot rows alone).
- The type-size knob raised, and a keyboard-only pass over the pips and Cast. The pips' and the
  gates' accessible names are read from the attributes, not heard.
- Hovering a figure: the tooltip text is read from `data-tooltip-text`, not shown by core's
  manager.
- A peer on the same fixtures: connect with `FIXTURE_OWN=<tag>` and every marker becomes
  `<marker>@<tag>`.

**Teardown.** The ten fixtures are kept. The walk deletes nothing but the chat cards its casts
posted (the hero's and the plain character's, found as messages made since the walk began that
speak as one of the three characters, listed by id and swept through the driver's ledger:
`api.track` each, `gm.sweepTracked({only})`); quote the sweep's result and the ledger the
driver prints. A refusal posts no card. Both seats' recorders, hooks and wrapped `warn` are
restored and the open sheets closed.

## The Followers tab's views

The tab's switch (Cards, Org chart, Locations) over a lord's followers
([MODEL](MODEL.md), "Followers"; lib [ORGANISATION](../lib/ORGANISATION.md), "The Followers tab's
service mode"). What a mock cannot prove: that the sheet takes lib's six actions by name and keeps the
choice across its own re-render, that a Send out and a Recall written through the follower's uuid land on
the stored rosters, and that a Player seat is held to the places it owns.

**Fixtures** (kept; found by marker, built when none carries it; this walk's own, since
`henchmen/service-*` are the organisation chart walk's and that walk reshapes and clears them). Every
step that needs a shape writes it again at its start, so a fixture left by the last run is not trusted:
- `character-sheet/followers-lord` — a `character`, `prototypeToken.actorLink` on, owned by the Player
  seat. Its `system.henchmenList` is exactly A and the officer.
- `character-sheet/followers-hench-a`, `-hench-b` — `character`s with `system.retainer` enabled,
  `category` `henchman`, `prototypeToken.actorLink` on. A's `managerid` is the lord's id; B's is **A's** id
  and A's `henchmenList` is exactly B (a chain of two: nothing else in core or here links one). The lord's
  list does not hold B, so the Cards view draws A and the officer and never B.
- `character-sheet/followers-officer` — a `character`, retainer `specialist` under the lord, on the lord's
  list. It is also the unit's officer, so it draws once, as the unit's head, and is no node of its own.
- `character-sheet/followers-unit` — an `acks-extras.group` with `system.unit.employerUuid` the lord,
  `officerUuid` the officer, `parentGroupUuid` blank, category `mercenary`, and one stack of an invented
  count (7) whose template is `character-sheet/followers-monster`, a `monster`. A stack is made with
  `acksExtras.lib.groups.addStack(group, monster, {count})` and is rebuilt only where it differs.
- `character-sheet/followers-place-a`, `-place-b` — `acks-extras.location`s with an empty
  `system.roster` and a `system.gmNotes` (a location with neither is pruned by the primary GM's window, so
  a kept place without a note vanishes between walks). The Player seat owns place A and only observes place
  B: `ownership` is `{default: 0, <player id>: 3}` and `{default: 0, <player id>: 2}`. Observer, not
  none, so the Send out dialog lists B and the refusal is reachable.

**Drive mechanics.**
- Open a **fresh** sheet for every step that reads a view's start or a width: the sheet keeps the choice in
  `#ui.followersView` on the instance, so only
  `new CONFIG.Actor.sheetClasses.character["acks-extras.AcksCharacterSheet"].cls({document})`, with
  `tabGroups.primary = "followers"` set before `render({force: true, position: {width, height}})`, is
  certain to start on Cards. The walk keeps its sheets in `globalThis.__fw.sheets` and closes the old one
  before it opens a new one.
- The switch is `[data-action="followersView"][data-view="cards|chart|locations"]`, pressed with
  `click()` and read back by `aria-pressed`; the sheet re-renders on the press, so wait for the attribute.
- What each view draws is read from the DOM under `[data-tab="followers"]`: Cards is
  `.acks-extras-frame__card[data-actor-id]`; the chart is `.acks-extras-org__tree` with one
  `li[data-key]` per node, the key being the follower's **uuid**; Locations is
  `.acks-extras-org-place` blocks, the block with no head link being the followers on no roster, and
  `li.acks-extras-org-chip[data-uuid]` the ones on a roster. The context functions behind them,
  `serviceChartContext` and `serviceLocationsContext` in `scripts/lib/org-chart-ui.mjs`, are not called by
  the walk: the markup is the observable.
- **Collapse all folds every branch with a child, the root's included.** Read B hidden and the root
  `aria-expanded="false"`; to see A's own branch folded alone, press A's card's `orgToggle` after Expand all.
- Show on a card resolves the follower through the nearest `[data-uuid]` (lib's
  `.acks-extras-org-card__leader` wrapper), since a chart card is not inside a `[data-actor-id]` wrapper.
- Send out is the card's `orgSendOut`, then the `DialogV2` it opens: set `select[name="place"]` to the
  place's uuid and press `button[data-action="ok"]`. Recall is the chart card's `orgRecall`, or, on
  Locations, the `orgRecall` inside `.acks-extras-org-chip__row[data-key=<uuid>]` (Recall is drawn only for
  a follower standing directly on a roster).
- A refusal is read from a wrapped `ui.notifications.warn` and compared with
  `game.i18n.format("ACKS-LIB.org.refused.notOwner", {name})`; the wrap is restored at the end.
- The Player seat is a real seat (`SEAT_PLAYER`), and its ownership is read through `isOwner` before a
  press, never assumed.
- A narrow window is a fresh sheet rendered with `position: {width: 460, height: 420}`; read the width the
  sheet took, since a minimum may hold it above 460, and the body part as
  `[data-application-part="body"]`.

**Steps**, on the GM seat unless named:
1. *Cards unchanged.* Open the lord's sheet on Followers. *Observable:* the switch is drawn with its three
   buttons in order, each with a tooltip, Cards pressed; one Follower Card per hireling on the lord's own
   list (A and the officer: 2) and none for B or the unit; the wage line is drawn; neither the chart nor
   Locations is.
2. *Org chart.* Press Org chart. *Observable:* the root card names the lord and carries a summary with a
   tooltip that names it and no controls; A and the unit stand under it, B under A; the four keys drawn are
   the lord, A, B and the unit; the unit's card head is the officer's Follower Card; the officer's uuid is
   drawn once and has no `li`; no Roll, Design, Add, Recipe or pen control, and the tools are Expand all and
   Collapse all alone; the total carries its tooltip; Show on A's card opens A's sheet.
3. *Fold.* Collapse all, Expand all, A's own fold, then `sheet.render()`. *Observable:* Collapse all draws
   the root alone (closed); Expand all draws all four, every branch open; A's fold hides B and leaves the
   unit; the view and A's fold survive the re-render; a fresh sheet opens on Cards.
4. *Send out.* On Org chart, Send out A to place A through the button and the dialog, then the unit to place
   B. *Observable:* place A's roster holds A and no other roster does; A's card foot reads "Out at" place A
   and the other cards' do not; place B's roster holds the unit, whose `parentGroupUuid` is still blank; B
   stands on no roster.
5. *Locations.* Press Locations. *Observable:* place A lists A, place B lists the unit; under "With <the
   lord's name>" stands B alone, and the lord is not drawn anywhere; each place's total reads a figure and
   carries a tooltip; Recall is drawn on A's and the unit's chips.
6. *Recall.* Press Recall on A's chip, then the unit's. *Observable:* no roster holds A, then none holds the
   unit, the unit's `parentGroupUuid` is still blank, and each stands under "With …" again with B.
7. *Player seat.* Join as `SEAT_PLAYER`, open a fresh sheet on Followers. *Observable:* the seat is no GM,
   owns the lord and place A, does not own place B; Cards, Org chart and Locations each render with the
   same followers; no Roll, Design, Add, Recipe or pen control on the chart; Send out of A to place A
   lands and raises no notice; Send out of A to place B is listed in the dialog, is refused with the
   notOwner notice naming place B, and writes nothing (place B's roster is empty, place A still holds A);
   no console error on the seat.
8. *A narrow window.* A fresh sheet at 460 wide on Org chart. *Observable:* `.acks-extras-org__scroll` has
   `scrollWidth > clientWidth`, `overflow-x: auto` and takes a sideways scroll, and the body part has
   `overflow-y` auto or scroll, is taller than its box and takes a vertical scroll.

**Not provable offline:** all of it. Nothing here has been read by a real seat before this walk.

**Teardown.** The eight fixtures are kept. The walk makes nothing beyond them:
`api.sweepTracked({only})` runs over the ledger's entries that carry no marker, and its result is
quoted (empty when nothing was built outside a fixture). The shape step runs once more at the end, so
both rosters are empty and the links stand as above; ownership stays as the fixtures' shape. Both seats'
recorders and the wrapped `warn` are restored and the open sheets closed.

**Walk:** `tools/live/character-followers-views.mjs` carries steps 1 to 8.

## Where a slot maximum and a ladder capacity come from

The Magic tab's level slots in levels mode and a capacity-only tradition's figure each carry a tooltip
naming their parts (`tabs/magic.mjs` `buildMagicTab`, `classes/casting.mjs` `stripHtml`). Walked
2026-11-27 on a test node, GM seat, by a scripted probe: 7 checks passed, no console error.

**Fixtures** (invented names, figures and page references; found by marker, kept):

- `character-sheet/levels-class`: a class whose one vancian tradition has NO key, with a first-level
  slot row giving levels 1 and 2. Levels mode is the class with no keyed tradition
  (`cast-capacity.mjs` `listTraditions`); a keyed one puts the tab in lists mode and the level rows do
  not draw.
- `character-sheet/levels-caster`: a character at level 1 bound to it, with spells at levels 1, 2 and
  3 (`character-sheet/levels-s1` to `-s3`; a level draws only where a spell stands) and stored maxima
  equal to the row at level 1, above it at level 2 and with no row figure at level 3.
- `classes/ladder-class` and `classes/ladder-caster`: a class whose one tradition names a `levelCap`
  ladder of two rungs and has no slots or points, and a character at a level between the rungs.

**Steps.**

1. Open the levels caster on the Magic tab. *Observable:* level 1's `Slots used /` and its maximum carry
   the class's slot-row tooltip with the class's page; level 2's maximum input is `is-overridden` and
   its tooltip names the figure the class gives; level 3's tooltip is the section reference alone.
2. Read the ladder caster's strip (`castingStripElement(actor, app)`). *Observable:* the capacity figure
   is the rung at the character's level, and its tooltip names the ladder, the rung, the class, the
   level and the class's page.

**Drive mechanics.** The module's own sheet mounts the strip with `traditions: false`, so a capacity
tradition draws there as its group's note (`noteTip`), not as the strip's figure; the strip's figure is
the system sheet's, and building the element is how a probe reads it without switching the actor's sheet.

**Teardown.** None: the fixtures are kept and the probe writes nothing else.

## A wielded weapon's tooltips name the parts of its front attack (T-0074)

The attack button and the damage line of a wielded weapon on the Equipment tab, Worn & wielded group,
read the parts from the attack seam with no throw made (`previewAttack`). Offline suite:
`tools/test-attack-tips.mjs`; what it cannot reach is the real system's rows and the rendered tooltip.

**Fixtures** (invented names and figures; found by marker, kept):

- `character-sheet/parts-hero`: a `character` with a score high enough that its Strength gives a
  modifier, holding `character-sheet/parts-blade` (a melee `weapon` with a damage die and a weapon
  bonus on attack and on damage), equipped, plus the effects below.
- On it, two ActiveEffects: `character-sheet/parts-boon` adding to `system.attack.mod.melee` (named
  "Test Boon") and `character-sheet/parts-edge` adding to `system.damage.mod.melee` (named "Test Edge"); and an `ability` carrying a roll-gated modifier on the
  attack throw (target `attackThrow`, gate `targetCondition`), the one a gate no target can satisfy.
- `character-sheet/parts-bow`: a missile-only weapon, equipped, to read the missile side.

**Steps.**

1. Open `parts-hero`'s sheet, Equipment tab, and hover the d20 button on the blade's row in Worn &
   wielded. *Observable:* the tooltip reads *Attack*, then the score, the system's attack bonus row
   (the stored remainder, where one is left), "Test Boon" with its figure and the weapon's bonus, joined by " · ",
   each with the actor's own figure; the gated modifier follows apart under "Not counted, in some
   cases only", named with its ability, its case and its page; the tooltip closes on the attack procedure's
   page reference. Where the hero's loadout writes an always-on attack bonus (a weapon focus or a fighting
   style it holds), that part is named by its ability, not by the loadout. The aria-label still reads
   "Attack with it".
2. Hover the damage line under the blade's name. *Observable:* the sentence about where the die came
   from, then "Damage modifiers:" with the Strength modifier, "Test Edge" and the weapon's bonus.
3. Compare with the roll: press the button with the dialog on and read the attack card's breakdown.
   *Observable:* the card lists core's folded bonus row where the tooltip lists the stored remainder
   and one line per effect, and the lines add up to the card's row; every other figure is the same
   (the card also carries the dialog's own direction and range rows, which are zero for a front
   attack at short range).
4. Hover the bow's button and damage line. *Observable:* the missile bonus row and no Strength
   modifier on the damage.
5. Disable "Test Boon" and re-render. *Observable:* its line is gone and the system's row shows the
   stored figure alone; the tooltip never throws and no notification appears at any render.

**Drive mechanics.** Walked on a test node, 2026-11-28, from a GM seat and a Player seat that owns the
hero. A step's start brings the fixtures to shape (Strength score, the blade's die and bonuses, both
weapons' `system.equipped`, both effects enabled); only one weapon is equipped at a time, so each is the
wielded row. Read the row, not the button by its roll id: the Rolls tab carries hidden buttons with the
same `data-roll`, so `querySelector('[data-roll^="wpn:<id>:atk"]')` finds one with no tooltip. The row is
`.acks-extras-frame__gear[data-item-id="<id>"]` (the wielded one carries `is-wielded`), its button
`button[data-action="roll"]` and its damage line `.acks-extras-frame__gear-line`, each with the string in
`data-tooltip-text`. Step 3 compares the tooltip's parts with `actor.system.getAttackThrowModifiers(kind)`
plus the weapon's own rows, summed; under the 14.2.0 system those rows already name an effect by its own
name and carry a zero "Melee Throw Bonus" row, which the tooltip drops. Notifications are counted by
wrapping `ui.notifications.notify` across the renders. Not reached by that walk: a roll-gated part held
back (step 1's last clause), the loadout's ledger naming, and a cold sheet's first render.

**Teardown.** None: the fixtures are kept; the walk writes nothing.
