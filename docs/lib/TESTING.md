# Lib — live-test recipe

Format per docs-doctrine: fixtures → steps → observable → teardown. Server and
driver mechanics are `C:\Proj\acks-rules\TEST_ENVIRONMENT.md`.

Of this recipe, `tools/live/markets.mjs` drives the party sheet's entry to the
hit-point tool (`node tools/live/run.mjs markets`; `tools/live/README.md` is
the contract), on a party and member it keeps as `markets/company` and
`markets/member` and brings to shape at its start
([../markets/TESTING.md](../markets/TESTING.md), Fixtures).
`tools/live/combat-round.mjs` drives "A player's End Turn starts the next
round". The rest is walked by hand.

`lib` is the shared surface every other feature reads, so a break here shows up
as ten features breaking. Walk this recipe before the others when several
report the same symptom.

## Fixtures

- Disposable `acks-extras.animal`, `acks-extras.group` and
  `acks-extras.template` actors.
- A disposable `acks-extras.location` actor, made a storage provider
  (`lib.storage.setProvider`): a location holds no goods until a GM turns
  that on.
- A disposable `character` and a `monster` to put inside them.
- Step 9's, kept and found again by marker (`flags.world.fixture`), and
  built carrying it where none stands: `lib/follower-employer` (a
  `character`), `lib/follower-hench` (a `character` on the employer's
  hireling list), `lib/follower-beast` (a `monster`) and its power
  `lib/follower-power`. The attack row's two throws and the two
  number-appearing dice are a create path: their messages are
  `lib/follower-throw-row`, `lib/follower-throw-die`,
  `lib/follower-appearing-dungeon` and `lib/follower-appearing-wilderness`,
  and a walk retires each before it throws again.
- The plain-number quantity's, kept and found again by marker
  (`flags.world.fixture`), and built carrying it where none stands:
  `lib/core-14-2-weight` (a `character` carrying a gear stack, a stack that
  declares a bundle size with `flags.acks-extras.gear.per`, a weapon with
  `system.quantity` 3 and a suit of armour; build the four items with
  `api.create` on the actor, then `api.mark` the actor),
  `lib/core-14-2-torch` (a world `item` holding more than one, with a
  `weight6`), `lib/core-14-2-sword` (a world `weapon`) and
  `lib/core-14-2-bundle` (a world bundle whose rows name the torch and the
  sword, each with a count); each is `api.fixture(marker, "Item", data)`.

## Core drive mechanics (non-obvious, learned live)

- **Sub-types need a world relaunch, not an F5** — `.claude/rules/live-testing.md`
  has the whole rule. Check `game.documentTypes.Actor` before concluding a
  model failed to register.
- **`storage.stash(source, provider, spec)` — the place is the SECOND
  argument**, and `spec` is an array of `{id, qty}`, not documents.
  `retrieve(provider, target, spec)` reverses it. Passing documents where a
  spec belongs returns `{ok: false}` with no throw.
- **Coin `cv` is the COPPER value.** A gold piece is `cv: 100`. Minting with
  `cv: 1` produces items that look right on the sheet and are worth a
  hundredth of what the test expects — every downstream spend then reports
  `insufficientGold` and the bug looks like it is in the spender.
- Mint coin with `money.mintCoin(holder, gp)`, or a named kind with
  `money.creditCoin(holder, [{name, cv, count}])` — an ARRAY. A bare object is
  not iterable and throws `credits is not iterable`.
- Hand-creating a `money` item instead is not equivalent: `coinSlots` reads
  `system.coppervalue`, which `creditCoin` sets and a hand-made item does not.
- **Value a purse with `money.purseGp(actor)`.** `money.coinTotalCp` takes
  plain item ROWS, and handed an actor it throws `(plainItems ?? []) is not
  iterable`.
- **A storage round-trip RE-CREATES the item, so a remembered item id is stale
  afterwards.** `stash` then `retrieve` returns an item with a new `_id`;
  `actor.items.get(oldId)` is undefined and every call taking that item then
  reports "missing". Re-fetch by name after any transfer.
- **A group's occupants are `system.stacks`, not a count**, and they are added
  by DROPPING an actor on the group sheet.
- `bracketRow(rows, value)` returns **nothing** off the end of a table rather
  than clamping to the last row. Every ladder in the family reads through it,
  so assert the miss.

### Driving an initiative roll

- **Core's speaker reads `canvas.scene._id`**, so a scene must be VIEWED and the
  canvas ready or `rollInitiative` throws on null before rolling anything. The
  canvas never finishes initializing in a backgrounded browser pane — drive this
  one through the capture driver's browser.
- **Start the combat first.** Core writes flags to every combatant mid-roll
  (`processOutNumbering`, `cleanupStatus`) while its own `lock-turns` flag makes
  `setupTurns()` bail, and on a combat that was never started that update throws
  inside `foundry.mjs` (`#recordPreviousState`, Object.assign on undefined). It
  reads as a module bug and is not one.
- **A roll aborted outside the initiative wrap leaves `lock-turns` set** (the
  wrap sets it back on a throw), and every later combatant write on
  that combat throws the same way. Clear it and `setupTurns()` before retrying,
  or the next check fails for the reason the last one did.
- **Core mutates the group flag object in memory as it rolls** (`initiative` goes
  from `-1` to the rolled total) and never writes it back. Within one client a
  second roll therefore finds the group already rolled, prints nothing, and the
  card correctly does not post — reset the flag between rolls.
- Form a group the way the tracker does: `combat.manageGroup([tokenDoc, …])`,
  two tokens minimum, both already combatants.

## Steps

1. Sub-types: create one actor of each lib type.
   *Observable:* `game.documentTypes.Actor` lists all three, each creates, and
   each opens its own sheet (`GroupSheet`, `TemplateSheet`; an animal opens
   the monsters feature's `FullMonsterSheet`).
2. Groups: drop a monster on the group sheet.
   *Observable:* a stack row appears naming it, with a headcount and the
   Individuate / Record casualties controls; `system.stacks` holds it.

   **A labelled stack's printed hit points.** Fixtures, kept and found by
   marker: `lib/labelled-hp-group`, an `acks-extras.group` actor, brought to no
   stacks at the start; `lib/org-monster` (below). Call
   `groups.addLabelledStack(group, {label, count: 2, fixedHp})` with a figure
   above the monster's hit dice's top, press the row's Individuate control on
   the sheet, then `groups.setStackPrototype(group, key, monster)` and
   `groups.materializeMember(group, key)`, with a `createActor` observer armed
   throughout. *Observable:* the stack stores `fixedHp`; the press adds no
   roster record; after the drop the one record's delta holds that figure as
   `hp.value` and `hp.max`, which no roll of the monster's dice reaches; the
   observer records no actor. Teardown: the fixtures stay.
3. Templates: import a table into the template and materialize it.
   *Observable:* the sheet stops saying it has no materialized tables and
   generates a document from them.
4. Storage: `stash(character, location, [{id, qty}])` then
   `retrieve(location, character, [{id, qty}])`.
   *Observable:* both return `{ok: true}` with a manifest; the item moves off
   the character's sheet and back, and `storedItems(location)` tracks it.
   `ownerOf` returns the stamping actor on the way in and attribution is
   dropped on the way out.
5. Money: `creditCoin(actor, [{name: "Gold", cv: 100, count: 500}])`, then
   `planCoinSpend` for an amount needing change.
   *Observable:* `coinSlots` reports `cv: 100, qty: 500`; the plan takes
   smallest-first and books the overshoot as change, and a spend it cannot
   cover plans nothing rather than part-paying.
6. Tables: `tables.registerTable({id, rows}, {source})` a ladder — the
   document must carry its own `id` or registration throws — read it with
   `bracketRow` inside and outside its bands, then
   `unregisterTable(id)`.
   *Observable:* in-band rows resolve, out-of-band returns null, and the
   deregistered table is gone from `hasDoc`. `citeOf` on a re-read document
   answers its stored page, and null for an absent table (the browser rows are
   `docs/location/TESTING.md` step 5). `quantity({value: "4", atLeast: true,
   per: " banner "})` answers `{value: 4, atLeast: true, per: "banner"}`;
   `meetsQuantity` of it is true at 4 and false at 3, `scaleQuantity(it, 3)`
   is 12, and `quantity("none")` is null. Pure functions: an in-page eval
   after `ready` proves only that the live namespace carries them.
7. Attack seam: roll an attack from a character sheet with a weapon the
   character is not proficient in, and `Hooks.on("acksLibPostAttackRoll",
   (actor, ctx, outcome) => …)` armed. *Observable:* the system's own attack
   card carries a **Non-proficient** row among the throw's modifiers, the
   hook fires once with the system's outcome, and `acksExtras.lib.attack.inFlight(actor)`
   is null again afterwards. Set the chat's roll mode to *Private GM Roll* and
   roll an ability throw.
   *Observable:* the dialog's mode select opens on that mode, not on *Public*,
   and pressing Roll without touching it posts a whispered card. Back on
   *Public*, with Dice So Nice active, roll from the GM seat while a player
   seat watches: *Observable:* the player's client animates the dice. Read
   what reached Dice So Nice with a wrapper on `game.dice3d.showForRoll` in the
   roller's page: its fourth argument is `null` for a public roll and the
   whisper's ids for a private one — an empty list there is nobody.
8. Vision and senses: with `manageVision` on, place a token of an actor with a
   declared lightless range.
   *Observable:* the token's vision matches `senses.sightRange`, and
   `await acksExtras.lib.vision.migrateWorld()` re-derives it for tokens
   already placed, answering `ran: true` with its counts. No macro ships for
   the sweep, so the call is the step; it writes to every scene in the world.
9. Follower card (`tools/live/follower-card.mjs` walks this step): open a
   plain `monster`.
   *Observable:* `FollowerCardSheet` renders on the frame — the root carries
   `acks-extras-frame` and `.window-header` holds `.acks-extras-frame__band`
   with the portrait glyph, the rank (`2 HD · Monster`), the name field and
   the chips — and its **Full sheet** chip (`data-action="fcOpenFull"`) opens
   `FullMonsterSheet` beside it. The body is `.acks-lib-follower-card` (no
   `readonly` class) with `.acks-extras-frame__cols.is-3`.
   Press the **Add skill** chip (`data-action="fcAddSkill"`).
   *Observable:* one new `ability` item lands on the monster with
   `flags.acks-extras.extras.category` `"skill"`, and its sheet's Mechanics
   tab reads Skill, not Unknown. Delete it by the id read back.
   Give the monster `system.details.appearing` `{d: "", w: ""}`, then
   `{d: "2d6", w: "3d10"}`.
   *Observable:* with neither formula stored the card shows no number-appearing
   block. With both, the Vitals column carries a **Number appearing** rule
   with a Dungeon and a Wilderness row, each with a die
   (`[data-action="fcRollAppearing"][data-check]`), and pressing each die
   posts one message under the monster's speaker, the system's appearing card
   rolling that row's formula. Read it off the card's `.dice-formula` and
   `.dice-total`: the system renders its roll into the message's content and
   attaches no `rolls`.
   Set a saves-as class on the monster's extras and star one of its powers
   (`[data-action="fcStar"]`, which writes `flags.acks-extras.fcStarred`).
   Make a `character` with a hireling list naming the monster and open its
   Followers tab. *Observable:* the compact card (`.acks-lib-follower-card.readonly`)
   shows the starred power under **Starred**, the saves row reads the
   monsters feature's "Saves as …" line, the name is a button
   (`.acks-lib-follower-card__name`) and **Dismiss** and the two throw
   buttons (`.acks-lib-follower-card__fact.is-roll`) render for the owner.
   Join as a player who can observe but not own the employer: the readings
   render, the name button renders, no Dismiss and no throw buttons.
   Record a calamity on a character hireling and leave its throw unmade.
   *Observable:* its compact card carries `.acks-extras-frame__dot` after
   the name with the pending tooltip. On an attack row of the editable card,
   press the row away from its controls, then its die. *Observable:* two
   chat throws of that attack; the pencil opens `.acks-lib-follower-card__attack-editor`
   under the row (`is-editing`) and nothing is written until a field changes.
   Commit keeps what it did not bake: on a sword row set Throw 8 and a
   damage bonus, and a label and attack bonus, then press **Commit**.
   *Observable:* the item carries the new name and bonus, and the row's
   label and bonus overrides are gone from `flags.acks-extras.fcOverrides.attacks`,
   while `target: 8` and `damageBonus` remain there and the row still shows
   Throw 8.
   The card as a RETAINER's own sheet is reached without the context menu:
   `actor.setFlag("core","sheetClass","acks-extras.FollowerCardSheet")` with
   `actor._sheet = null` on either side of the write, since `ClientDocument#sheet`
   memoizes. The expand control is injected into the header at render
   (`.acks-lib-fc-expand`), not into the card body, so a body query for it finds
   nothing and reads as a missing feature.
   *Observable:* pressing it three times leaves **one**
   `.acks-extras-character-sheet` in the document. A second window is the
   frame-id collision — both copies answer to one id, and the survivor is the
   one that rendered last.
   The sheet **Full sheet** opens is the registry's `default` for the type,
   which is where the UI preset writes its answer (`ui-preset.mjs`, in memory
   on each client). Set it on THIS client alone — flip `default` to the
   system's entry in `CONFIG.Actor.sheetClasses.character` — rather than
   changing the world's preset, a shared setting other sessions are reading.
   Press **Full sheet** on a character henchman's card. *Observable:* the
   system's character sheet opens, not this module's; flip `default` back and
   the module's opens. A card whose type has no other default still opens this
   module's full sheet. A reload undoes the flip either way.
9b. No card on hire. Make a `character` and set
   `system.retainer.enabled: true` on it, once at create and once by update
   on a second one. *Observable:* neither carries `flags.core.sheetClass` and
   both open on the character type's default.
9a. Design-canvas geometry survives a ratio it cannot read. On an open character
   sheet, `element.classList.remove("acks-extras")` — the one class that
   publishes `--acks-extras-k`.
   *Observable:* the art box stays 202×202 and the band emblem 22×22. Before the
   ratio was registered these measured 257 and 256, the image's own dimensions,
   and the window header grew to match. Re-add the class and confirm the knob
   still moves both: `fontScale` 18 with the sheet **reopened** gives 260 and 28.
   Reopening is the step — the ratio reaches a window at render, so changing the
   setting under an open sheet leaves it at the size it opened with.
   The build strips are **character-only** — `profileStrips` returns nothing
   for a monster, so a monster card is the wrong fixture for checking pill
   styling and reads as "the strips are broken". Reach the card for a
   character directly, since the character's default sheet is the system's:
   `new CONFIG.Actor.sheetClasses.character["acks-extras.FollowerCardSheet"].cls({document: actor}).render(true)`.
   *Observable:* 19 pills under `.fc-build`, an `on` pill painted burgundy and
   a `gold` one gold. The same pill grammar renders on equipment's Inventory
   **Training** row (`.acks-lib-build`) — check both when either changes.
   What lights a weapon pill is `weaponTokenClasses` — one reading of a grant
   token or a stored pick (`all`, `missile:all`, `melee:<size>`, a group, a
   named weapon) shared with the Class modifiers editor; the picks-to-pills
   recipe is the abilities recipe's weapon-proficiency step, the editor's the
   classes recipe's size-trained class step. Unarmed is lit whenever any
   source declares weapon training.

9b. Managed effects (class training + equipment loadout). Build a character,
   apply a class through `applyClass`, and equip two weapons so a loadout
   effect with changes actually exists (a lone plain weapon yields none, and
   no effect is written). Add ONE hand-made effect as the control.
   *Observable:* on the Effects tab the LOADOUT row shows a lock instead of the
   trash and keeps its toggle and edit controls, while the hand-made row keeps
   its trash. The class-training row is locked the same way, but where the
   loadout row keeps its edit control the training row carries one that goes
   to the Stats tab: its Training editor is the one place that document is
   edited, because two controls for one document can disagree on screen.
   `effect.delete()` on a managed one is refused and warns naming its owner;
   the hand-made one deletes, by a real trash click. Emptying
   (`update({changes: []})`) and disabling both succeed on a managed effect.
   Re-applying the class replaces the training effect (the authorized path),
   and `refreshLoadout` collapses duplicate loadout effects to one.
   **Delete the ACTOR last and confirm it goes** — a per-effect refusal that
   caught the cascade would make every such character undeletable, and nothing
   else in this list would show it.

10. The imported library, in a world that has imported classes with
    acks-importer 3.0.0 — so the library is in a pack and `game.items` is empty
    of it.
    *Observable:* `acksExtras.lib.library.libraryItems().length` exceeds
    `game.items.size`; the class list on a character's Class tab is populated;
    an imported ability's sheet shows relation NAMES, not raw `def.*` ids; a
    language granted by a class resolves to a document. Each of these read
    `game.items` before and rendered blank.
11. Template generation destination: open an imported template actor and press
    Generate.
    *Observable:* the new actor is in a top-level **Generated** folder in the
    Actors sidebar — never the template's own folder, and never a pack.

12. Initiative card: a scene with six tokens in a started combat — three in one
    combat group, two in a second (one of them hidden), one ungrouped — then
    `combat.rollInitiative(everyId)`.
    *Observable:* ONE public card, each group a single row named `Group 0` /
    `Group 1` listing its members, the ungrouped combatant its own row, sorted
    highest first, Name and Total only (no empty Result column); plus a
    Judges-only card carrying the hidden combatant's row, whispered to the GM
    seats. Join as **Player** and confirm the public card is visible and the
    Judges' card is not (`message.visible === false`). Turn `initiativeCard` off
    and roll again: core's one message per roller is back, unchanged. Rolling a
    single combatant posts a one-row card. No console errors on any of it.
13. Begin Combat and initiative in a combat that holds a combatant with no token:
    a combat of one tokened combatant and one tokenless one, built by
    `combat.createEmbeddedDocuments("Combatant", [{actorId}])` with no
    `tokenId`, both with no initiative, marker `lib/initiative-tokenless`. Make
    the tracker show the step's own combat (`ui.combat.viewed = combat`) before
    pressing anything, and press the tracker's footer
    `[data-action="startCombat"]` on the GM seat.
    *Observable, Begin Combat:* `combat.started` is true, `combat.round` is 1,
    each row's initiative is a number, one notice names the tokenless row and says
    the combat runs on Foundry's own start and initiative with no surprise step and
    no grouping, no Surprise Matrix or declaration prompt opens, the console
    records no error, `flags.acks.lock-turns` reads false and `flags.acks.initDone`
    reads true.
    *Observable, rolls:* the combat is now begun, which the system's rollAll
    requires (`flags.acks.initDone`). Set both initiatives to null, press Roll All,
    then set them to null again and press Roll NPCs, then null them again and press
    each row's own roll: after each press every row the press covers carries a
    number, no second notice shows for the combat, and `flags.acks.lock-turns`
    reads false. (Roll NPCs numbers only the NPC rows, so build the actors with
    that in mind.) The wraps this step walks are registered `MIXED`: a `WRAPPER`
    that skips the system's method is unregistered by libWrapper after the first
    press that does, so the presses are walked in one session with no reload, and
    the console records no "did not chain" error from libWrapper and no "Error
    detected in module" notification at any press.
    *Observable, grouping:* press the tracker's group control on the two rows, and
    press it a second time: no group is stored (`combat.getFlag("acks", "groups")`
    reads as it did) and no second notice shows.
    *Observable, a second Begin:* end the combat, build a second one of the same
    shape, and press Begin Combat on it with no reload: it starts as the first
    did.
    *Teardown:* `api.sweepTracked()` deletes the combat, and core's
    `Combat#_onDelete` activates the combat the deleting client has viewed, so the
    tracker must view none before the sweep (`ui.combat.viewed = null`).

### The compendium sidebar

The whole surface is world configuration, so it is driven and read from page
context; no canvas is needed.

**Build the pre-restore shape on purpose.** A world already arranged correctly
proves nothing, and the arrangement this exists to undo is a real one:

```js
for (const f of game.folders.filter(f => f.type === "Compendium")) await f.delete();
const bad = await Folder.create({ name: "ACKS II", type: "Compendium" });
const cfg = {};
for (const p of game.packs) cfg[p.collection] = { folder: bad.id, sort: 900000, locked: false };
cfg["acks-extras.a-pack-that-no-longer-ships"] = { folder: bad.id };  // the dead entry
await game.settings.set("core", "compendiumConfiguration", cfg);
```

Then run the macro the way a Judge does — `pack.getDocuments()`, find
`acksLibRestore00`, `execute()`, and click **Restore it** in the dialog.
Observables, all readable off `game.folders` and the setting:

- the system's own declared trees exist again and hold the system's thirteen
  packs — `ACKS Rulebook` (7), `ACKS II Revised Rulebook › Equipment` (2) and
  `› Setting` (2), `Judges Journal` (1), `VTT Vitals` (1). **Core's tree is the
  observable that matters**; a pass that leaves them empty has done the old
  wrong thing.
- this module's packs and every `ACKS Cookbook — …` world pack sit under
  `ACKS II — Extras`, imports in `From your books` with a sub-folder per
  series and each Judge's shelf in a `Judge` folder inside its series' (or
  directly inside `From your books` for the ACKS library's). Every folder of
  this module's tree reads `#8a6d13` but the `Judge` ones, `#636466`; read
  `String(folder.color)`.
- the stale `ACKS II` folder is GONE, and so is the dead configuration entry
  that named it. If the folder survives, look for a config entry whose pack no
  longer exists — that is what used to pin it open.
- `pack.locked` is `true` again for a system pack and `false` for a cookbook
  pack: the reset drops the override, it does not set a value. Read `locked`,
  not the config keys — cleared keys remain present with value `undefined`, so
  `Object.keys(entry).length` lies.
- run it twice: the second run creates no folders and files nothing. Its
  message reads `0 compendium(s) filed`, and the setting is not written — wrap
  `game.settings.set` on the instance for the length of the run and count the
  calls that name `compendiumConfiguration`. Then give one pack an override
  where it stands (`pack.configure({ ownership: … })`) and run it again:
  exactly that one is filed, and the override is gone.

**The gentle pass must create NOTHING** in a world that is already right.
Reload and diff `game.folders.filter(f => f.type === "Compendium")` across the
reload — a second empty copy of the tree appearing here is the bug this design
exists to prevent.

**A new line's shelf materializes with its pack, not before.** No import in a
world whose lines all have packs can mint one, so drive the same call `packFor`
makes:

```js
const made = await foundry.documents.collections.CompendiumCollection
  .createCompendium({ label: "ACKS Cookbook — Test Line — Item", type: "Item" });
await acksExtras.lib.packs.fileImportedPack(made.collection, "Test Line");
```

Exactly one folder appears (`Test Line`), and the pack is in it. Then exercise
the DELETE path: `deleteCompendium()` the pack and run the restore again — the
now-empty line shelf is swept, because a restore also collapses empty shelves
inside this module's own tree.

**A restore closes a Judge's shelf again, and files it only when it was
opened.** The door that makes one is not on the api, so import it from the
address the page loaded:

```js
const lib = new URL("modules/acks-extras/scripts/lib/", document.baseURI).href;
// true when this address is the loaded module and not a second copy
(await import(`${lib}compendium-folders.mjs`)).restoreCompendiumLibrary === acksExtras.lib.packs.restoreCompendiumLibrary;
const { judgeLine } = await import(`${lib}library.mjs`);
const { ensureLibraryPack } = await import(`${lib}library-target.mjs`);
const shelf = await ensureLibraryPack("Item", judgeLine("Test Line"));
```

With a Player seat joined beside the Judge's, read
`game.packs.get(shelf.collection).visible` on the Player's client: `false` as
the shelf is made, and a restore files nothing.
`shelf.configure({ ownership: { GAMEMASTER: "OWNER", ASSISTANT: "OWNER",
TRUSTED: "OBSERVER", PLAYER: "OBSERVER" } })` makes it `true`; the next restore
files exactly one pack and it is `false` again. `deleteCompendium()` and one
more restore remove the shelf's folder and its configuration entry.

**Join as Player** and call `restoreCompendiumLibrary({confirm:false})`: it
warns, returns null, and neither the folders nor the setting change. Confirm the
cookbook packs are still `visible` to that seat — the ownership reset must not
cost players sight of the library.

## A lined shelf is part of the library

**Fixture.** A world compendium you create, labelled for a line the ACKS books
do not use:
`CompendiumCollection.createCompendium({ label: "ACKS Cookbook — Dolmenwood — Item", type: "Item" })`,
holding one class Item with a `system.key`.

1. **Negative control first, on the build you are replacing.** Confirm
   `libraryItems()` does NOT count it. Without this the positive result proves
   nothing — the shelf might simply have been found all along.
2. Run the same read on the build under test. The class is counted,
   `classItems()` lists it, and the chargen page's class `<select>` offers it by
   name.
3. **Order.** Put a document of the SAME name on the unlined shelf and on the
   lined one, then resolve it by name. The unlined one wins, whichever pack
   Foundry registered first — the sort exists so this does not depend on that.
4. **Cost, measured — not assumed.** With the lined shelf populated, reload and
   time `whenReady()` from a fresh F5. Record the elapsed milliseconds, the
   resulting `libraryItems().length`, `libraryPacks("Item").length` and the total
   document count across the shelves. Warming touches every line's shelf rather
   than four packs, and this number is the reason the widen was allowed to ship.
   **Take it more than once and report a RANGE.** The measured spread was
   1.1–3.7 s on ~2030 documents across ten shelves; a single reading here looks
   authoritative and is not. Take it only while nothing else is driving the
   world — another agent reloading in the same window shares or contends the
   load, and a contended reading is worse than none because it will be acted on.
5. **The DELETE path.** Delete the compendium and read again: the count returns
   to what step 1 saw. A shelf that goes away must stop being answered for.

## A generator opened before the library is warm

The failure this catches is permanent, and only a REAL cold render produces it.

**Drive mechanic — winning the race with auto-warm.** A plain navigate followed
by an immediate script call reliably lands AFTER the library has warmed itself,
so the cold path is never entered and the check passes vacuously. Batch the
navigate together with a tight polling loop that yields (`setTimeout` at ~5 ms —
a busy-wait deadlocks the page's own scripts), waiting for `game`, `game.packs`,
`game.actors` and `acksExtras` to EXIST and acting the instant they do, without
waiting for `game.ready`. Prove the render really was cold before trusting the
result: `game.ready === false` and the shelf reporting `pack.size === 0` against
a non-zero `pack.index.size` at click time. A run that cannot show both of those
proves the handler, not the race.

6. Create the lined shelf from the section above **after** the world has reached
   `ready`, so it is genuinely cold and unwarmed — `registerLibraryWarm` has
   already run.
7. Open a character sheet and click **Generate Scores** — a real click, not a
   scripted construction.
   *Observable:* on the FIRST open, without reloading, the injected boxes are all
   present and populated and the class list includes the fixture class. Before
   this was fixed the page rendered core's own two columns with no injected
   element at all, and stayed that way for the life of the window even after the
   shelf finished loading.
8. Reopen the generator in the same session.
   *Observable:* identical — this is the warm path, and it proves the await did
   not cost the case that already worked.

## The UI preset and its prompt

Fixtures: none beyond a disposable `character`, `monster` and
`acks-extras.party` actor for steps 1–5. Step 6's are kept and found by
marker: `lib/look-character` (a `character` the Player seat owns), its
embedded weapon `lib/look-weapon`, and `lib/look-monster` (a `monster` the
Player seat owns). State to reset afterwards: the two world settings
(`uiPreset` back to `acksExtras`, `uiPresetPrompted` back to `false`) and the
client `look` back to `world`.

1. **The prompt fires once.** Set `uiPresetPrompted` to `false` and reload as
   the Gamemaster. Observable: a *Default look and sheets* dialog with three
   radio options, this module's checked, and two buttons. Close it with the
   X and reload: it returns. Press *Keep as is*: `uiPresetPrompted` reads
   `true`, `uiPreset` is unchanged, and a reload shows no prompt.
2. **The ladder, per preset.** For each of `foundry`, `acksCore`,
   `acksExtras`, set `uiPreset` and read the flagged default for
   `CONFIG.Actor.sheetClasses.character`, `.monster` and
   `["acks-extras.party"]`: the character default is this module's sheet under
   `acksExtras` and `foundry`, the system's under `acksCore`; the monster
   default is the follower card under `acksExtras` and `foundry` (the lib's
   own choice survives the round trip), the system's under `acksCore`; the
   party sheet is this module's under all three. Opening each fixture actor
   after a change opens the flagged class — the change closes and forgets
   open world sheets, so no reload is needed for a world actor.
3. **The look follows.** With the client `look` at `world`: `foundry` sets
   `data-acks-look="core"` on `<html>` and removes `body.acks-lib-sheet-theme`;
   the other two do the reverse. Set the client `look` to `book` and repeat
   `foundry`: the attribute stays absent — a player's own choice stands.
4. **A pin outranks the ladder until a preset is applied — through either
   door.** Pin `core.sheetClasses.Actor.character` to the system's sheet and
   run `refreshSheetDefaults` (dynamic-import `scripts/lib/ui-preset.mjs` in
   page context): the character default stays the system's. Then CHANGE
   `uiPreset` through `game.settings.set` — the route Configure Settings
   takes; a set to the value already stored fires no `onChange` and drops
   nothing — and read `core.sheetClasses` after the returned promise settles:
   the pin is gone and the character default is this module's, and
   `new actor.sheet.constructor` names the module's class. Applying from the
   prompt (`applyUiPreset`) drops the same pin.
5. **Applying from the prompt.** Reset the flag, reload, choose *ACKS system
   sheets*, *Apply*: a toast names the preset, Foundry's reload-all
   confirmation appears, and `uiPreset` reads `acksCore`.
6. **System style on one Player seat, surface by surface.** On the Player
   seat alone, set the client `look` to `core`, then `core.uiConfig`'s
   `colorScheme` (both halves) to `light` and then `dark`. No world setting
   changes. Open, in each scheme:
   - each fixture on its default sheet: this module's character sheet, item
     sheet and follower card;
   - the system's character and weapon sheets: the
     `CONFIG.<Doc>.sheetClasses.<type>` entry whose key starts `acks.`,
     constructed with `{document}`;
   - the lib roll dialog, with `rollDetailsDialog` fired and not awaited;
   - an attack card the seat posts with
     `actor.makeAttackThrow({item, attackType: "melee", skipDialog: true})`,
     swept by its id afterwards.

   Observable: `data-acks-look="core"` on `<html>`, no `.application.acks-ui`
   root, a `body` without `acks-lib-sheet-theme`, every text element in a host
   face (Signika, or Foundry's own display faces on the names and figures of this
   module's sheets; its labels are read in step 7), and
   Foundry's own backgrounds in both schemes. The window headers stay
   burgundy: the `acks` system's stylesheet paints every `.window-header`,
   core's windows included.

   Mechanic: `core.uiConfig`'s change handler reaches the hotbar, so once
   `compose()` has closed it, render `ui.hotbar` again before the set, or the
   set throws in `Hotbar._onResize`.
7. **System style drops the capitals, and Book style keeps them.** On the Player
   seat of step 6, with step 6's three fixtures open (this module's character
   sheet and item sheet, and the follower card), read the computed
   `text-transform`, `font-family`, `font-weight` and `letter-spacing` of every
   visible text element in each, first with the client `look` at `core`, then at
   `book`, with the windows rendered fresh after each change. List the elements
   by `querySelectorAll` over the window root, keep those that have a text node
   of their own, and group the readings by selector.
   **Observable:**
   - Under `core`, `text-transform` reads `none` on every element, with no
     exception; the label elements (the sheet's field and section labels, chips,
     tab captions, the card's key labels) read Foundry's body face and a
     `letter-spacing` of `normal` or `0px`. Their `font-weight` is 600 where the
     capitals rule sets a weight of its own; a rule that sets none leaves the
     weight the element inherits (the frame's overline reads 400), as
     `DECISIONS.md` 2026-11-19 rules. A tab caption whose tracking comes from a
     feature rule over the design system's `.acks-tab` reads `normal` too.
   - Under `core`, an element whose capitals rule sets no `font-family` (a rule
     with no `--acks-caps-font` read and a face other than `--acks-font-ui` or
     `--acks-font-body`) is read for the face it inherits. A label that reads a display or banner face is a finding for the
     triage ledger: it names a label whose face comes from a second rule.
   - Under `book`, the label elements read `uppercase`, the display, banner or
     UI face their rule names, the weight their rule sets, and the tracking each
     rule writes.
   - The seams are undefined under `book` and defined under `core`:
     `getComputedStyle(document.body).getPropertyValue("--acks-caps-font")` is
     empty, then the body face, and `--acks-caps` reads `uppercase`, then `none`.

   Teardown: the client `look` back to `world`.

## A combatant whose actor was deleted

Covers `patches/combat-round.mjs`. The wedge is invisible offline — mocked
globals never call `nextRound`.

**Fixtures.** A scene (activate it), two actors, and a token for each with
`actorLink: true`. A combat on that scene with a combatant per token,
`flags.acks.initDone` set, an initiative on each, and `{round: 1, turn: 0}`.
Then **delete one of the two Actors from the sidebar** — the token and its
combatant stay, and `combat.turns` reads `[..., null, ...]` for `t.actor`. An
UNLINKED token will not reproduce it: its delta is the actor.

**Steps and what proves each.**

1. **The reported symptom, if the patch is out.** `await combat.nextRound()`
   raises `Cannot read properties of null (reading 'hasEffect')` and
   `combat.round` is unchanged.
2. **The real trigger.** `ui.combat.element.querySelector('[data-action="nextRound"]').click()`
   twice: `game.combat.round` goes 1 → 2 → 3. The click handler swallows the
   throw, so read the round, never the absence of an error.
3. **The stand-in does not outlive the call.** After it returns, the orphan
   combatant's `actor` is `null` again and
   `Object.prototype.hasOwnProperty.call(combatant, "actor")` is `false`.
   A leaked stand-in surfaces as `combatant.actor?.render is not a function`
   from `Combat#updateCombatantActors`, one call later.
4. **`skipDefeated` on.** Merge `{skipDefeated: true}` into the core
   `combatTrackerConfig` setting, then advance twice: this is the only path
   that reads `isDefeated` — and through it `actor.statuses` — off the
   stand-in. Restore the setting after.
5. **Rolling over the end.** Set `turn` to `turns.length - 1` and call
   `nextTurn()`: core delegates to `nextRound`, and the round advances.
6. **A healthy combat is untouched.** Delete the orphan row and advance again —
   still works, and the patch passed core through without defining anything.

**Teardown.** Sweep the combat, the scene and the surviving actor by uuid; the
deleted actor is already gone and reads back as `missing`.

## A player's End Turn starts the next round

Covers the relay in `patches/combat-round.mjs`. `tools/live/combat-round.mjs`
walks the whole section (`node tools/live/run.mjs combat-round`). The defect
is one client's copy of the combat disagreeing with the server's. Nothing
offline holds a second client, so this needs a GM seat and a player seat open
at once: the driver's two browsers, never two pane tabs.

**Fixtures, kept and found by marker.**
- The scene `lib/round-scene`, never activated or viewed.
- Three actors: `lib/round-ally` and `lib/round-foe`, `monster`s only the GM
  owns, and `lib/round-pc`, a `character` the Player seat owns.
- A linked token for each on the scene: `lib/round-ally-token` (friendly),
  `lib/round-foe-token` (hostile) and `lib/round-pc-token` (friendly).
- The combat `lib/round-combat`, on `lib/round-scene`, with a row per
  token: `lib/round-ally-row`, `lib/round-foe-row` and `lib/round-pc-row`.
  The walk puts it on that scene at its start where it has none, and its
  teardown leaves it neither active nor begun, since Foundry stamps every new
  effect in the world with the current combat.

Each section brings them to shape at its start:
- ownership is written whole, and every seat may observe the scene;
- no actor carries an effect with a status;
- the combat has `flags.acks.initDone` set and `lock-turns` cleared;
- initiatives are ally 6, foe 4 and PC 1, at round 1 with the turn on the
  PC's row, so the PC is up and last.

The advance posts an announcement, which is a create path. The message is
marked `lib/round-message`, and the next run retires it before it advances.
An out-of-turn call that gets through posts one too: it is marked
`lib/round-message-out-of-turn` and retired the same way.

**Drive mechanics.**
- Three conditions make the desync, and the walk asserts each:
  - The system's `initiativePersistence` setting reads `reset` or `reroll`.
    `keep` never calls `resetAll`. The walk sets `reset` where it finds `keep`
    and restores it afterwards.
  - At least one row is one the player does not own. A player who owns every
    row may write them all, so nothing desyncs.
  - The player's row is last. The footer gives a player End Turn (`nextTurn`),
    which reaches `nextRound` only past the last row.
- With every initiative equal, the system sorts a hostile row first. So the
  friendly ally must outroll the foe; otherwise both seats put the foe up and
  the desync hides in the order.
- `ui.combat.render({combat})` views a combat in a seat's tracker without
  activating it, since activating it would also move a peer's tracker.
- A client that deletes a combat activates the combat its tracker then shows,
  and a combat with no scene is shown on every scene; a kept combat therefore
  carries a scene of its own.
- Compare `_source.initiative` on the two seats.

**Steps and what proves each.**
1. **The real trigger.** From the Player seat, run
   `ui.combat.element.querySelector('.combat-controls [data-action="nextTurn"]').click()`.
   **Observable:** both seats read round 2, with the same order, the same
   combatant up, the same highlighted row and the same initiatives. The GM
   reads every initiative empty, so the round's reset reached the server. The
   player's page records no refused write, neither an unhandled rejection nor
   an error toast. One announcement is posted, by the GM's seat.
   Unguarded, only the round agrees. The player reads every initiative empty
   and puts the foe up, while the GM keeps last round's initiatives and puts
   the ally up. The player's page records "lacks permission to update Combat".
2. **The next initiatives reach the player whole.** The GM writes ally 6 (last
   round's value), foe 3 and PC 2.
   **Observable:** both seats hold the same initiatives, order and combatant
   up. Unguarded, the ally stays empty on the player's seat: a write equal to
   the server's value changes nothing, so nothing is sent to correct the
   seat, and it stays wrong until a reload.
3. **Refusals.** From the player's page, call
   `socketlib.modules.get("acks-extras").executeAsGM("libNextRound", {combatId, round: round - 1, turn})`.
   **Observable:** it answers `{error: "stale"}`. With the turn moved to the
   ally, the same call at the current round and turn answers
   `{error: "notYourTurn"}`. The player's own `combat.nextRound()` then
   changes no round on either seat, leaves the player's initiatives as the
   server holds them, and posts nothing.
4. **The tracker's Done control.** The section shapes the fixtures again with
   the ally up and views the combat on the GM's seat, empties the page's
   recorders, then clicks
   `ui.combat.element.querySelector('li.combatant[data-combatant-id="<ally row>"] .combatant-control.action-done')`.
   The system adds that button to every row and toggles `done` by id without
   awaiting it, so a refusal is an unhandled rejection a tick later.
   **Observable:** `CONFIG.statusEffects` holds `done` before the click, the
   recorders hold no error, and the ally's `actor.statuses` holds `done`
   afterwards. With `done` unregistered, the toggle throws,
   the recorders hold it and the actor never gains the status. The effect the
   press made is tracked by its uuid and swept.

**Teardown.** The fixtures stay. The persistence setting is restored where the
walk changed it, and the Done effect is swept by its uuid.

## Captions bound to their controls

Covers `a11y.mjs`. Nothing offline sees it — the binding is made on a rendered
DOM that mocked globals never build. The observable is a counter, not a look.

**Fixtures.** Two `acks-extras.trap` items (two windows of one class is the
point), one `acks-extras.vehicle`, one `acks-extras.location`, one
`acks-extras.class`, a `character`, and three `monster`s hired to that character
so the roster has rows.

**The probe.** Paste this with the windows below open. `inSummary`,
`hreflessInSummary`, `noIdName` and `nameless` must read 0 and `dupIds` must be
empty; `noLabel` and `deadLabel` are counted, not gated, and the paragraph under
the block says what the standing numbers are and why.

```js
const LABELABLE = 'input:not([type=hidden]),select,textarea,meter,output,progress,'
  + 'prose-mirror,multi-select,multi-checkbox,string-tags,file-picker,color-picker,'
  + 'range-picker,document-tags,formula-input,hue-slider,autocomplete-tags,code-mirror';
const INTERACTIVE = (el) => (el.tagName === 'A' && el.hasAttribute('href'))
  || ['BUTTON','SELECT','TEXTAREA','LABEL','DETAILS','EMBED','IFRAME'].includes(el.tagName)
  || (el.tagName === 'INPUT' && el.type !== 'hidden');
const ours = (el) => !!el.closest('[class*="acks-extras"]');
const ctrls = [...document.querySelectorAll(LABELABLE)].filter(ours);
console.log({
  inSummary: [...document.querySelectorAll('summary *')].filter(ours).filter(INTERACTIVE).length,
  hreflessInSummary: [...document.querySelectorAll('summary a:not([href])')].filter(ours).length,
  noIdName: ctrls.filter(c => !c.id && !c.getAttribute('name')).length,
  noLabel: ctrls.filter(c => !c.labels?.length && !c.closest('label')
    && !c.getAttribute('aria-label') && !c.getAttribute('aria-labelledby')).length,
  nameless: ctrls.filter(c => !c.labels?.length && !c.closest('label')
    && !c.getAttribute('aria-label') && !c.getAttribute('aria-labelledby')
    && c.closest('.form-group')?.querySelector('label')).length,
  deadLabel: [...document.querySelectorAll('label:not([for])')].filter(ours)
    .filter(l => !l.querySelector(LABELABLE)).length,
  misbound: [...document.querySelectorAll('label[for]')]
    .filter(l => !document.getElementById(l.htmlFor))
    .map(l => `${l.textContent.trim().slice(0, 20)} -> ${l.htmlFor}`),
  dupIds: [...new Set([...document.querySelectorAll('[id]')].map(e => e.id)
    .filter((v, i, a) => a.indexOf(v) !== i))],
});
```

**What the two counted numbers stand at, and why they are not zero.** With every
window below open, `noLabel` reads **72** and `deadLabel` reads **5**. Both are
template work this pass cannot do from the DOM, and `nameless` is the part of
`noLabel` it can: a control whose group has a caption. That one reads 0, and a
rise in it is the regression to chase.

The 72 are controls with no caption anywhere near them — the document `name` box
in a sheet header, whose only cue is its placeholder, and the character sheet's
fact grid, whose captions are `<span>`s in a layout the pass will not rewrite. A
name for those has to be authored. Of the 5 dead captions, 3 belong to the
system's own sheets and are out of this repo's reach; the 2 in the Full Monster
sheet are a caption over a drop target and a `<label>` used as a rollable
heading, and both are fixed by writing the template, not by binding anything.

**Windows the run must have open when it samples** — a zero with nothing open
proves nothing: the module character sheet, an abilities item sheet, the class
sheet, the Full Monster sheet on every tab, a vehicle sheet, the location sheet
on Contents and Recruitment, the henchmen roster, the equipment item sheet, both
trap sheets, and the scene config.

**The two overruled bindings are only visible on the SYSTEM's own sheets**, and
this module's sheets are the registered default, so they have to be opened by
class:

```js
new CONFIG.Actor.sheetClasses.character['acks.fe'].cls({ document: actor }).render(true);
new CONFIG.Actor.sheetClasses.monster['acks.ye'].cls({ document: monster }).render(true);
```

On the character sheet, the two `Climb` captions must resolve to two DIFFERENT
inputs (`system.adventuring.climb` and `system.movementacks.climb`) — one id for
both is what the pass re-mints. `misbound` keeps exactly one entry per open
monster sheet, the header's `Throw` — so two with the Full Monster sheet and the
system's own sheet both up. The system writes a `for` for an id it never writes
and puts no control behind the caption, so there is nothing to bind and the
attribute stands as authored. An entry naming anything else is a regression.

**Four observables that are not counters.**

1. **The summary is a toggle again.** With a roster row closed, click a GM row
   action: `details.open` stays false and the action fires. Then reach the same
   button by keyboard — it takes focus, which the anchors it replaced could not.
2. **A caption activates its control, and the write lands.** Click the caption
   text of a vehicle sheet checkbox; re-read `actor.system` and confirm the
   value changed. A ticked box that did not write is the failure this catches.
3. **A caption over a GROUP still ticks nothing.** Click "Key attributes" on the
   class sheet: no checkbox changes. That heading fronts a row of boxes each in
   its own label, and binding it to the first would be a mis-association.
4. **Two windows of one class stay separate.** With both trap sheets open, click
   each sheet's "Trigger" caption: focus lands in *that* sheet's input, and
   `dupIds` is empty. This is what the removed literal ids used to break.

Re-run the probe after editing a field on a sheet that submits on change:
`nameless` must still be 0, which is what proves the binding re-runs when a part
is replaced rather than only on first render.

**Teardown.** Sweep the trap, vehicle, location and class items and the actors
by uuid.

## A sub-type opens on this module's sheet, not the system's

The failure this covers is invisible offline and permanent in a world once it
starts: a stored default outranks `makeDefault` for every later registration,
so re-registering the sheet proves nothing about the worlds that are broken.

**Fixtures.** One disposable item of each sub-type this module defines
(`acks-extras.trap`, `.class`, `.race`, `.variation`, `.attitude`).

1. **Build the broken world on purpose.** As GM, merge a pin into the world's
   own setting — `core.sheetClasses` — naming the SYSTEM's sheet id for two of
   the sub-types, then reload the page. Read the id out of
   `CONFIG.Item.sheetClasses[type]` rather than typing it: the system's classes
   are minified, so it is `acks.G` in one release and something else in the
   next. Before the fix, opening either item throws
   `The partial systems/acks/templates/items/v2/details/details-<type>.hbs
   could not be found` and no window appears — that throw IS the reproduction.
2. **Observable after reload:** every `acks-extras.*` entry in
   `CONFIG.Item.sheetClasses` carries the `default` flag on this module's own
   sheet, `game.settings.get("core","sheetClasses").Item` no longer holds any
   `acks-extras.*` key, and each fixture opens on its own sheet class
   (`TrapSheet`, `ClassSheet`, `RaceSheet`, `VariationSheet`, `AttitudeSheet`).
   The setting write is its own cleanup: the repair deletes exactly the keys
   the step added.
3. **A single document pinned by hand is left standing.**
   `item.setFlag("core","sheetClass", <system id>)`, null its `_sheet`, and
   open it. The system's sheet renders — no throw — and its description tab
   carries one `.hint` line pointing at the type's own sheet. This is the
   fallback partial; without it this is the same thrown render as step 1.
4. **A player seat repairs itself.** Join as Player with the pin in place and
   confirm the same defaults: the reclaim is per client and must not wait for
   a GM. Only the pin's removal is the GM's.

**Teardown.** Delete the fixture items by id. Confirm
`game.settings.get("core","sheetClasses").Item` is back to the shape it had
before step 1.

## A relayed call acts for the seat that sent it

Covers `sockets.mjs` `runRelayed` and the handlers that authorize against it.
Every step is a console call from a real PLAYER seat, since that is the attack.
The module's own UI never forges a sender. The last step is the positive
control.

**Fixtures (as GM, each id recorded with `api.track`):**
- "Relay Own", a `character` the Player seat owns.
- "Relay Other", a `character` only the GM owns, carrying one plain item.
- A `acks-extras.location` actor with its market switched on, so
  `system.market.goods` exists.
- A formation holding "Relay Own", with no mapping kit on it.

The player reaches the transport as
`const s = socketlib.modules.get("acks-extras")`. `s.executeAsGM` resolves
with the handler's return value, so every refusal below can be read directly.

1. **A forged GM id buys nothing.** Call `s.executeAsGM("partyRequest",
   {formationId, type: "role", payload: {actorId: <Relay Own id>, role:
   "mapper"}, requestUserId: <a GM's user id>})`.
   **Observable:** the member's `roles` do not gain `mapper`, and no
   "declared" card is posted, because the kit gate refused a player.
2. **An omitted id buys nothing.** Call `s.executeAsGM("marketsSale",
   {locationUuid, sellerUuid: <Relay Other uuid>, itemId: <its item id>,
   qty: 1})` with no `requestUserId`.
   **Observable:** it resolves `{error: "notYours"}`, and the item is still on
   Relay Other.
3. **Companion creation needs the character and the creature.** Call
   `s.executeAsGM("companionCreate", {ownerUuid: <Relay Own uuid>, abilityId:
   "x", index: 0, uuid: <Relay Other uuid>})`.
   **Observable:** it resolves `null`, and `game.actors.size` on the GM seat
   is unchanged.
4. **The hidden influence roll needs the actor.** Call
   `s.executeAsGM("resolveHiddenRoll", {actorUuid: <Relay Other uuid>, tone:
   "diplomacy"})`.
   **Observable:** no chat message is posted (compare `game.messages.size`
   before and after).
5. **Only a Judge announces a lost party.** Call
   `s.executeForOthers("lostDiscovered", {days: 3, fakedHexes: 1})`.
   **Observable:** no dialog opens on the GM seat.
6. **Control.** From the party sheet's own controls, the player takes up a
   role that needs no kit (scout) for Relay Own.
   **Observable:** the member's `roles` gain it, and the declaration card names
   the player.

**Teardown.** `api.sweepTracked()` for the actors. The formation is disbanded
from its sheet, which is its own delete.

## Two windows on one GM seat automate once

Covers the seat election (`automation-client-logic.mjs`,
`automation-client.mjs`), the relay gate in `sockets.mjs`, and the gates at
their callers (MODEL.md, "Which window automates").
`tools/test-automation-client.mjs` is the offline half. It cannot see the
server's real relay order, a real unload or a crashed page. Walked on core
14.369 with the capture driver: three browsers, about 5 minutes.

**Hold.** The active GM's seat, alone, and no world relaunch. Any other
window on that seat is a third voter, and one still running code from before
the election doubles every write with nothing in a census to show it. Count
the seat's joins in the server's debug log before and after
(TEST_ENVIRONMENT). A reload reuses its session and logs no join.

**Windows.**
- A and B, two driver browsers joined on the active GM's seat. Each is its
  own profile, so crashing one leaves the other.
- P, a third driver browser on a player seat.

**Fixtures**, each `api.create()`d or `api.track()`ed: a scene with a 100 px
grid of 5 ft, a `character` P owns, and a party actor with that character
dropped on its sheet and its token on the scene (docs/formation/TESTING.md,
"Fixtures").

**Drive mechanics.**
- The driver exposes no DevTools session of its own. Attach a second client
  to its browser's debug port (`/json/version`, then `Target.attachToTarget`
  with `flatten` on the `/game` page). Through it,
  `Page.addScriptToEvaluateOnNewDocument` installs a boot recorder, a
  `Page.reload` lets it watch a whole load, and `Page.crash` kills the page
  with no unload.
- Read a window's view with `(await
  import("/modules/acks-extras/scripts/lib/automation-client.mjs")).automationCensus()`.
  The URL is the one the module loaded, so this is the live instance. A
  `null` in a game window means a second copy loaded.
- Count the writes a window starts by wrapping `Hooks.call` and tallying
  names that begin `preCreate`, `preUpdate` or `preDelete`. Core calls a
  document's pre-hooks only on the client that asks for the write. Leave out
  `preUpdateToken` in the window that moves the token. A bill that advances
  the clock makes the lead write about 80 actor updates (the clock's
  watchers); the follower's tally stays 0.
- Count relayed calls on `socketlib.modules.get("acks-extras").functions`,
  the map of each window's registered wrappers, by wrapping an entry. Every
  GM window enters a request there; the follower's wrapper declines it, so
  the follower's write tally is the proof.
- Move with `tokenDoc.update({x: tokenDoc._source.x + 500})`: 25 ft on that
  grid. Read a bill off the record's `clock` (`turnsTotal`, `roundsPartial`
  and `carryFeet`, at `turnDistance` feet per turn).
- A reloaded page is a new window with a new id. Its `hello` does not read as
  the lead returning, so with no `bye` the old lead is replaced only by a
  ping or by the new page's own claim after the join wait.
- Nothing on a page can be read after it unloads. Record unload-time state
  in `localStorage`, which survives the reload: the transport's `readyState`
  and `writable`, and the engine's `writeBuffer` length, beside each seat
  emit.
- Time a takeover in a foreground wait, and log the measured seconds.
- The sweep reports the party token `failed`, with "does not exist": the
  party's deletion takes its token. The scene's removal proves it gone.

**Steps.**
1. **The seat settles.** Open A and wait 4 s, then open B and wait 4 s.
   **Observable:** both censuses name the same `lead`, exactly one reads
   `isLead: true`, and both read `settled: true`. Neither boot recorder
   caught a throw.
2. **One adoption.** Create the party actor in the window that does not lead.
   **Observable:** the formations setting gains one record, and the party's
   `flags.acks-extras.formationId` names it on the first read and still names
   it 5 s later. The lead's tally holds the adoption, and the follower's
   holds only its own `preCreateActor`.
3. **One bill per move.** Move the party token three times in the window
   that does not lead.
   **Observable:** the clock bills 75 ft, and `clock.lastPosition` is the
   last destination. The lead wrote, and the follower's tally is 0.
4. **One relayed request.** P toggles a role its character holds, through
   `executeAsGM("partyRequest", {formationId, type: "role", payload:
   {actorId, role: "scout"}})`. A toggle run twice ends where it began.
   **Observable:** P's promise resolves, the member gains `scout`, and one
   declaration card is posted. Only the lead wrote. Then P sends
   `executeForEveryone("reloadFog", sceneId)` with A and B viewing the scene:
   `canvas.fog.load` runs in both.
5. **A closing lead hands over.** `location.reload()` the lead, by script in
   that window.
   **Observable:** the other window reads `isLead: true` within 5 s, through
   the `bye` (0.07 to 4 s measured), before the reloaded page has loaded. The
   reloaded window then follows it, its boot recorder holds no error, and the
   next move bills once, written by the new lead.
6. **A crashed lead is replaced.** Read the census, then `Page.crash` the
   window that leads.
   **Observable:** the survivor leads within 20 s, a ping and its wait (6 to
   9.5 s measured), and the next move bills once.

**Teardown.** `api.sweepTracked()` from a window still alive, with the other
windows' ledgers tracked into it first, quoted. Then confirm from any seat
that the formations setting no longer holds the run's record.

## A load's sweeps run in one window

Covers the gates at the `ready` sweeps: the compendium filing
(`compendium-folders.mjs`) and the defence-band migration (`monsters/module.mjs`).
Walked on core 14.369 with the capture driver: three browsers, about 3
minutes.

**Windows.** A and B on the active GM's seat, C on the Assistant GM's seat.
The boot recorder and the `Hooks.call` tally are the previous section's. The
recorder's script runs before Foundry's, so it polls for `Hooks` and wraps it
when it appears (3.4 to 4.5 s into the load, measured). Key the tally on the
hook and the document's id, or its name for a create.

**Fixtures**, all through A's ledger:
- a `monster` whose `flags.acks-extras.extras.defenses.immunities.effects` is
  a string.

**Steps.**
1. **One window sweeps.** Install the recorder in all three windows, then
   `Page.reload` all three at once. Reloading one of two GM windows hands the
   lead to the other, and the reloaded window follows, so neither sweeps on
   that load: reload every window, or a lone one.
   **Observable:** the band's `effects` is an array with the string kept
   in its note. The lead's tally alone holds the monster's `preUpdateActor`.
   The other GM window's tally and the Assistant's hold none of it, and no
   recorder caught an error.

The compendium filing needs a pack with no folder, a world setting a shared
test world's other sessions rely on, so it stays offline here.

**Teardown.** `api.sweepTracked()` from A, quoted.

## A dropped bundle arrives as its goods

Covers `bundles.mjs` (`unpackBundle`, `deliverItems`), the character sheet's
drop, and the markets' `deliverGoods`. The drop is a real drag from the Items
sidebar onto the sheet, made from the PLAYER seat: an owner's gesture is the
path that embedded bundles whole.

**Fixtures (as GM, each id recorded with `api.track`):**
- "Bundle Hero", a `character` the Player seat owns, open on this module's
  sheet. It carries "Bundle Arrows", an `item` with `system.quantity` 5.
- World items the player can see: "Bundle Sword" (`weapon`); "Bundle Arrows"
  (`item`, quantity 20, identical to the carried stack apart from quantity);
  "Bundle Coin" (`money`, `coppervalue` 100, quantity 0).
- "Bundle Kit", a `bundle` world item whose `system.itemList` rows point at
  those three: the sword ×3, the arrows ×1, the coin ×7. Add a fourth row
  whose `uuid` points at a fifth world item, "Bundle Ghost", then delete that
  item, so the row resolves to nothing.

1. **The drop.** As the player, drag "Bundle Kit" from the Items sidebar onto
   the sheet's inventory.
   **Observable:** no `bundle` item is on Bundle Hero
   (`actor.items.filter(i => i.type === "bundle").length === 0`). There are
   three "Bundle Sword" documents, all unequipped. "Bundle Arrows" is one
   stack of 25, the carried stack topped up with no second stack created.
   "Bundle Coin" holds 7. One warning names "Bundle Ghost" and nothing else.
   "Bundle Kit" is still in the sidebar with its four rows.
2. **A dead uuid with a living name.** Edit the sword row's `uuid` on "Bundle
   Kit" to a uuid that does not exist, keeping its `name` and `type`, and drop
   it again.
   **Observable:** three more swords arrive, found through the library by name
   and type. The other rows deliver again too: the arrows stack reads 45 and
   the coin 14, still one of each, and the ghost warning repeats.
3. **A purchase.** In page context, `const { deliverGoods } = await
   import("/modules/acks-extras/scripts/markets/engine/trade.mjs")`, then
   `await deliverGoods(hero, {entry: {data: <Bundle Arrows>.toObject()}, qty:
   4})` and `await deliverGoods(hero, {entry: {data: <Bundle Sword>.toObject()},
   qty: 2})`.
   **Observable:** the arrows stack reads 49 with no second stack, and there are
   two more swords. `api.track` every sword id read back from the result's
   `created`.

**Teardown.** `api.sweepTracked()`. Deleting Bundle Hero takes everything the
drops and purchases delivered with it.

## Coin: one stack, moved and never copied

Covers `money.mjs` and `money-logic.mjs`, the stack half of `item-model.mjs`
(`divideStack`, `joinStacks`, `perStoneOf`, `sumWeight6`), `stack-prompt.mjs`,
`coin-order.mjs` on each sheet that hosts it, `bundles.mjs` `landCoin` and
`refuseGoods`, and the drag mark and both guards in `patches/goods-drag.mjs`. The banked-coin
sweep is the location feature's ([location TESTING](../location/TESTING.md)),
the wage run the henchmen feature's, and the till and the changer the markets
feature's; each of those recipes carries its own coin steps.

**Drive notes (learned live):**
- **A drop is a real `DragEvent` on the sheet's element**, carrying
  `{type: "Item", uuid}` as `text/plain`:
  ```js
  const dt = new DataTransfer();
  dt.setData("text/plain", JSON.stringify({ type: "Item", uuid }));
  sheet.element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
  ```
  The sheet must be rendered first (`await actor.sheet.render({force: true})`).
- **Read the result only once it has stopped changing.** A hand-over creates
  on the receiver and then deletes from the giver, so a read taken straight
  after the drop shows the coin on both. Poll the two purses until four reads
  in a row agree.
- **Count value, not rows.** Sum `coppervalue × quantity` over both actors
  before and after every step: a copy shows as value that appeared, a loss as
  value that went.
- **An unlinked token's actor is reached through the token**
  (`scene.tokens.get(id).actor`), and a token that still matches its actor has
  `delta: null`. Its coin is written through `token.actor`, never through a
  path into the delta.
- **Foundry stops a drop on a sheet the seat does not own** before the sheet's
  handler runs, so a player's drop on an observed sheet proves the permission
  and not the guard.
- **Deleting a place posts a card.** Sweeping a storage provider runs the
  delete policy, which whispers a "was destroyed" card to the GMs. Read its id
  back as the newest message naming your fixture and `api.track` it, then
  sweep again.
- **A choice in the coin-order block is a `change` on its select.** The block
  is `.acks-extras-coin-order[data-coin-order]`, its selects
  `[data-coin-order-half="payFrom"]` and `[data-coin-order-half="receiveInto"]`,
  the fold `[data-coin-order-gather]` and the note
  `.acks-extras-coin-order__note`. Set the select's `value` to a store key
  (`""`, `item:<id>`, `place:<uuid>`) and dispatch a bubbling `change`. The
  write is not awaited by the event, so read
  `actor.getFlag("acks-extras", "coinOrder")` once it has stopped changing.
- **Put coin where a step needs it with `into`.**
  `creditCoin(holder, credits, {into: "item:<id>"})` lands it in that
  container. No landing reaches a locked container, so coin behind a lock is
  made as a row of its own carrying `flags.acks-extras.containedIn`.
- **A place keeps coin for somebody through `storage.depositCoin(place,
  {ownerUuid, ownerName, coppervalue, quantity, name})`**, and a vault is made
  by `acksExtras.location.payIntoVault(holder, gp)`, which resolves to the
  vault's actor. The feature made that actor, so `api.track` it.
- **The system's own sheet is opened beside the module's**, without changing
  the actor's sheet: `new (Object.values(CONFIG.Actor.sheetClasses.character)
  .find((s) => s.id.startsWith("acks.")).cls)({document: actor})`, then
  `render(true)` and `changeTab("inventory", "primary")`.
- **The world setting is set in the settings window**, under its own label:
  `game.settings.sheet`, the field `[name="acks-extras.coinScope"]`, a bubbling
  `change`, then the form's submit button. Read the value it held first and put
  that back when the step ends.
- **No GM seat means no GM page.** Close the GM seat's page and wait on the
  player's client until `game.users.activeGM` reads null before the step that
  expects `noGm`.
- **A sheet's refusal is read off the notification.** Wrap
  `ui.notifications.warn` for the length of a step and read what it was
  handed; a warning that fades is otherwise indistinguishable from none.

**Fixtures (as GM, each id recorded with `api.track`):**
- "Coin Hero", a `character` the Player seat owns, on this module's sheet. It
  carries "Coin Pouch", a container, and "Coin Strongbox", a container whose
  lock is shut (`flags.acks-extras.container = {locked: true, opened: false}`).
  Its coin is made with `money.creditCoin`: Gold ×100 and Silver ×20 loose, a
  Gold row of 50 in the pouch, and a Gold row of 30 behind the strongbox's
  lock. It also carries "Coin Sword", a `weapon` with a quantity of 3.
- "Coin Payee", a `character` holding one Gold row of 5 and no smaller coin.
- "Coin Merc", a `monster` the Player seat owns, holding a Gold row of 12. It
  opens on the follower card.
- "Coin Faction", an `acks-extras.faction`; "Coin Cart", an
  `acks-extras.vehicle`; "Coin Company", an `acks-extras.group` of the
  Mercenaries category; and "Coin Party", an `acks-extras.party` created with
  `flags.acks-extras.formationId` naming a formation that does not exist,
  which writes no formation record.
- "Coin Bank", an `acks-extras.location` the Player seat can see and does not
  own (`ownership.default` at observer), keeping a Gold row of 200 for the
  Hero. The Hero's vault, keeping 300 gp.
- "Coin Scene", created with `active: false`, holding tokens of the Hero, the
  Payee, the Merc and the Bank, and one UNLINKED token of a second monster,
  "Coin Brute". The vault stands on no scene.
- The uuid of one `money` document in a system compendium, as the shelf coin.

1. **Weight.** Read `itemModel.perStoneOf(gold)` and
   `itemModel.systemCoinsPerStone()`.
   **Observable:** the two are equal and a whole number. `weight6Of(gold)` is
   `100 × 6 / rate`, and `sumWeight6` over the Hero's coin rows equals one
   division of all their counts, with no row rounded.
   `hero.system.encumbrance.value6` exceeds the same figure with every coin
   row's count at 0 by exactly that sum. Reload the page and read it again
   before touching the Hero: the figure is the same.
2. **A rate of the coin's own.** Open the Silver row's sheet in edit mode,
   type a count in the band's **Per stone** field, and close.
   **Observable:** `flags.acks-extras.gear.perStone` holds the number,
   `perStoneOf(silver)` returns it, the band reads it back with the stack's
   weight beside it, and the Hero's `encumbrance.value6` moved by the
   difference. Clear the field: the flag is `null` and the placeholder shows
   the system's rate.
3. **Divide and join.** On the Hero's sheet press the scissors on the loose
   Gold row, enter 30 and confirm.
   **Observable:** two loose Gold rows, 70 and 30, and the same total value.
   Drag the 30 onto the 70: one row of 100. A count of the whole stack and a
   count of 0 are each refused with a warning; a dismissed prompt says
   nothing. None of the three writes.
4. **A transfer makes exact change.** `await money.transferCoin({from: payee,
   to: merc, gp: 0.7, gate: false})`: the Payee and the Merc hold only gold.
   **Observable:** `{ok: false, reason: "noChange"}`, a warning naming the
   Merc, and neither purse changed. Pay the Hero instead (`to: hero`): one
   Gold leaves the Payee and three Silver come back out of the Hero's purse.
   The Payee is down exactly 7 sp in value, the Hero up exactly 7 sp, and no
   coin was created.
5. **The standing order, and no coin from nowhere.**
   `await money.mintCoin(hero, 10)`, then `await money.sinkCoin(hero, 5)`,
   with the Hero's order unstated.
   **Observable:** the loose Gold row gained 10. The sink leaves the purse
   exactly 5 gp lighter, taken from the Silver and the loose Gold rows. The
   pouch's row still reads 50 and the strongbox's 30, and no row holds more
   coin than it did before the sink.
6. **A follower card moves coin.** From the Player seat, open Coin Merc's card
   and drop the Hero's Silver row on it. Then drop the shelf coin on it twice.
   **Observable:** the Silver row is gone from the Hero and the Merc holds
   every Silver the Hero held; total value is unchanged by the first drop. The
   shelf coin adds 2 to the Merc's row of its kind, or makes one row of 2
   where the Merc held none, and the card's equipment list names each coin
   row with its count.
7. **A token's own actor.** Divide 25 off the Gold in the Hero's pouch and
   drop the pile on the Brute token's sheet. Then drop the token's Gold row
   back on the Hero's sheet.
   **Observable:** the pile leaves the Hero and sits on the token's actor,
   while the world actor "Coin Brute" holds no coin. Dropped back, it joins the
   Hero's loose Gold row and the token's row is gone. No warning names a token.
8. **A sheet that lists no goods.** As GM drop on Coin Faction's sheet the
   Hero's loose Gold row, the shelf coin, a piece of the Payee's gear, and a
   world `item` from the sidebar. Drop the same gear on Coin Company's sheet,
   and the gear and then the Gold row on Coin Party's sheet. Then give the
   Player seat ownership of the party and of the gear's holder, and drop the
   gear and the Gold row on the party's sheet from that seat.
   **Observable:** one warning per drop, in one wording, naming the sheet's
   actor (`refuseGoods`). None of the three holds an item it did not hold
   (`actor.items.size`), and the giver still holds what was dragged.
   `game.settings.get("acks-extras", "formations")` is what it was before the
   party sheet opened. The Player seat's drops prove the party sheet's
   `_onDropItem`; the GM's prove its member drop.
9. **A hold.** Drop the shelf coin on Coin Cart's sheet twice, then a pile
   divided off the Hero's Gold. Drop the hold's Gold row on the Merc's card,
   on the Hero's sheet, and on the faction's sheet.
   **Observable:** the shelf coin is one row of 2 on the cart. The pile leaves
   the Hero. Out of the hold it moves to the Merc and to the Hero, each time
   joining the row of its kind, and the faction refuses it with the hold
   keeping it. A crate that is not coin, made on the cart and dragged to the
   Hero, still moves.
10. **An unstamped arrival.** Stamp a Gold row on the Payee for an owner
    (`flags.acks-extras.storage.ownerUuid`), then hand the Payee a Gold pile
    from the Hero.
    **Observable:** the pile becomes a second, unstamped row. The stamped
    row's count is unchanged.
11. **Stores, and how far a payment reaches.** Read
    `money.coinStores(hero, {within})` and `money.spendableGp(hero, {within})`
    at `"all"`, at `"hand"`, at the Bank and at Coin Scene.
    **Observable:** at `"all"` the stores are coin carried loose, the pouch,
    the strongbox, the vault, then the Bank. The strongbox is `shut` with
    `takesCoin: false`, the vault is `vault: true`, and from the Player seat
    the Bank is `writable: false`. At `"hand"` only the first three are
    listed; the Bank's reach adds the Bank, and so does the scene's, which
    leaves the vault out. `spendableGp` at each reach is the worth of that
    reach's rows less the strongbox's, and `purseGp(hero)` is the worth of
    everything carried, the strongbox's included.
12. **The order, stated on the sheet.** From the Player seat open the Hero's
    sheet on its equipment tab. In the Purse rule choose the Bank under **Pay
    from** and the pouch under **Receive into**.
    **Observable:** the rule's caption states what is on hand and what is kept
    elsewhere. Each choice is one `updateActor` whose only change is
    `flags.acks-extras.coinOrder`, the flag holds `{payFrom: "place:<uuid>",
    receiveInto: "item:<id>"}`, and a re-render draws both selects on those
    choices with the sheet still on its equipment tab. **Pay from** offers no
    strongbox, and neither does **Receive into**.
13. **A payment the seat cannot write.** Still as the Player, with that order:
    `transferCoin({from: hero, to: payee, gp: 25})`, then `sinkCoin(hero, 10)`,
    then a transfer of more than the Bank still keeps.
    **Observable:** each resolves `{ok: true}`. The first takes 25 gp from the
    Bank's row for the Hero and lands it on the Payee, neither of which the
    seat owns. The second takes 10 gp more from the Bank and lands it nowhere.
    The third empties the Bank's row, which is deleted, and draws the rest
    from the stores in their standing order, coin carried loose first. The
    Bank is still among the Hero's stores, with no rows.
14. **An arrival follows the order.** `transferCoin({from: merc, to: hero,
    gp: 2})`, then `setCoinOrder(hero, {receiveInto: "place:<Bank uuid>"})` and
    a second transfer of 6 gp, then `creditCoin(hero, [{cv: 100, count: 2}])`.
    **Observable:** the first arrival joins the pouch's Gold row. The second
    becomes a row at the Bank stamped for the Hero by uuid and name. The
    credit, which is no payment and so is not relayed, is carried loose.
15. **More than everything.** `transferCoin({from: hero, to: payee, gp:
    100000})`.
    **Observable:** `{ok: false, reason: "insufficient"}`, a warning naming the
    Hero, and no row changed.
16. **No GM.** Close the GM seat's page. From the Player seat repeat one
    transfer to the Payee and one sink.
    **Observable:** both resolve `{ok: false, reason: "noGm"}`, each with the
    warning that a GM must be connected, and neither purse changed. Bring the
    GM seat back before the next step.
17. **The world's standing reach.** As GM open the settings window, find
    **Paying with coin kept elsewhere**, and set it to each of its three
    values in turn. At each, read `coinStores(hero)` with no `within`, open the
    Hero's sheet, `sinkCoin(hero, 5)`, and pay the Hero 1 gp from the Merc.
    **Observable:** the field is a select of three options under that label
    with a hint. At the scene value the stores are those on hand and the Bank,
    the sheet's note states that reach, and the sink draws on the Bank first.
    At the on-hand value the stores are those on hand alone, the note says
    so, the sink leaves the Bank's row as it was, and the arrival is carried
    loose although the order names the Bank. At the widest value there is no
    note and the arrival lands at the Bank. Put the setting back to what it
    was.
18. **The system's own sheet.** Open the system's sheet for the Hero on its
    inventory tab.
    **Observable:** `.acks-extras-coin-order-line` sits under the money
    header, holding the same block on the same choices, beside a summary of
    what is kept elsewhere. A choice made there writes the same flag, and the
    module's sheet draws it on its next render. The line is there while coin
    sits in a carried container.
19. **The follower card.** From the Player seat open Coin Merc's card.
    **Observable:** with nothing but loose coin the card draws no order block.
    Give the Merc a container: the block appears. Each row holding more than
    one carries a divide control (`[data-action="fcDivide"]`, the row's id in
    `data-stack-id`). Dismissed, it writes and says nothing; a count of 0 is
    refused with a warning; a count of 1 makes a second row and the block
    offers **Gather coin (1)**. Pressing it folds the two rows, says how many,
    and the control goes. Choose the container under **Receive into**, then
    pay the Merc 2 gp: the coin lands in the container.
20. **A group's purse.** Open Coin Company's sheet. Drop the Merc's loose Gold
    row on it, then make a second Gold row on the group and re-render.
    **Observable:** the Purse section reads its hint while the group holds no
    coin. The dropped row is handed over: the group's purse is up by exactly
    what the Merc's is down. With two rows of one coin the section offers
    **Gather coin (1)**, and pressing it leaves one row worth the same. A
    purse row is a drag source: its `dragstart` puts `{type: "Item", uuid}` on
    the event, and dropped on the Hero's sheet it is handed over into the
    container the Hero's order names.
21. **The drag handle on the system's sheet.** Open the system's sheet for the
    Hero on its inventory tab (drive notes: the system's own sheet), after the
    Hero holds the Coin Sword row.
    **Observable:** the Sword row's quantity input takes focus and its text
    selects with the mouse, and the row is dragged by its name. The row itself
    carries no `draggable` class, and holds one `.draggable` name element.
    A coin row has no name handle, carries `draggable` on the row itself, and
    drags from anywhere on it: dropped on the Hero's other Gold row it joins
    as in step 3. Render the sheet twice: a coin row is marked once and the
    Sword row is never marked.
    Walked alone, the step takes a character created with no items and given
    one weapon row of two, kept under `lib/drag-handle`. The sheet draws again
    a few seconds after its first render and moves its rows, so the pointer is
    placed after that. A press on the input and a drag across the figure
    selects it: a digit typed next replaces the figure, the write lands, and
    no `dragstart` reaches the row.
22. **A member riding in a party token pays its mate.** Fixtures: "Coin Rider
    A", a `character` the Player seat owns holding Gold ×10, and "Coin Rider
    B", a `character` holding none, each enrolled in one party through the
    token HUD's formation button on Coin Scene, which deletes their own tokens so
    both ride in the party token as stashes (the join and detach mechanics are
    in [formation TESTING](../formation/TESTING.md), "Core drive mechanics").
    From the Player seat read `money.coinReach(riderA, riderB)`, then
    `await money.transferCoin({from: riderA, to: riderB, gp: 4, upTo: true})`.
    **Observable:** reach is `{can: true, reason: null}`, the transfer answers
    `{ok: true, paidCp: 400}`, Rider A holds Gold ×6 and Rider B Gold ×4 with
    no `notTogether` warning. The same call from Rider A to a character whose
    only token stands on another scene is refused `notTogether` and neither
    purse moves.

**Teardown.** `api.sweepTracked()`. Deleting the actors takes their coin with
them, and deleting Coin Scene takes the tokens. The Bank and the vault each
post a "was destroyed" card as they go (drive notes); track those and sweep
again. Confirm the world setting reads what it read before step 17.

## The attack seam: rows on the system's card

Covers `patches/attack-throw.mjs` — the wrapper on `makeAttackThrow`, on the
actor model's `getAttackThrowModifiers`/`getDamageModifiers` and on the
weapon's `getAttackTypes`/`getDamageModes`/`getDamageFormula` — and the three
contributors that ride it: the conditions' math (`status-effects.mjs`), the
equipment feature's rows (`equipment/attack-mods.mjs`) and the Follower
Card's overrides (`apps/follower-card-sheet.mjs`).

**Fixtures (as GM, each id recorded with `api.track`):**
- "Seam Hero", a `character` the Player seat owns, 2nd level, STR 16, with a
  sword, a battle axe and a hand axe, proficient in swords only
  (`flags.acks-extras.weaponProficiency` = `swordDagger`, styles
  `single,twoHanded`).
- "Seam Goblin", a `monster` with one attack, placed as a token and targeted.
- "Seam Guard", a `monster` with a sword item, for the Follower Card.
- A scene holding a token of each.

Drive mechanics: arm
`Hooks.on("acksLibPostAttackRoll", (actor, ctx, outcome) => (window.__seam ??= []).push({ctx, outcome}))`
on the seat that rolls; `outcome.result.attack.modifiers` carries the throw's
rows as `{label, value}`, `outcome.attackRoll.formula` the sum, and
`outcome.damageRoll` the damage. Contributors answer the system's modifier ask
directly, so `ctx.terms` holds only what a caller passed in (the Follower
Card's overrides) and is empty for every other attack. `skipDialog: true`
skips the system's dialog; step 3 keeps it, which is the recipe's one real UI
interaction.

1. **A proficient attack adds no row.** On seat A,
   `actor.makeAttackThrow({item: sword, attackType: "melee", skipDialog: true})`.
   **Observable:** the card's throw lists the system's own rows (**STR
   Modifier**) and none from the module; the outcome's modifiers hold the
   system's labels alone, and `acksExtras.lib.attack.inFlight(actor)` is null
   afterwards.
2. **The non-proficient package is one row.** Attack with the battle axe,
   first with no equipment tables imported, then after Manage Imports'
   Rebuild tab (one shelf, mode Rebuild) has materialized the rulebook's `equipment` document
   (`acksExtras.lib.tables.getDoc("equipment").tables` lists
   `zeroLevelAttackThrow` and `nonProficientUse`).
   **Observable:** the card lists **Non-proficient** once each time — the
   cancelled STR bonus alone before the import, and the character's throw
   less the imported throw of a character of no level, less the STR bonus,
   after it; `system.attack.throw` reads as stored afterwards.
3. **The grip is a damage mode.** With the sword alone in hand, open the
   system's dialog (no `skipDialog`).
   **Observable:** the damage mode opens on the alternate (the sword's 1d8);
   choosing the base rolls 1d6. From the item sheet, the 1H and 2H rows each
   open on their own mode.
4. **A condition's row.** Mark Seam Goblin Defending on the palette and attack
   it with the sword.
   **Observable:** the card carries the defence's row under the condition's
   name (**Defending (target)**), signed against the attacker, and the throw's
   target reads as the system's 10 + AC. No notice is raised: the row sits on
   the card itself, and the conditions' notice is for a shift a card cannot
   show.
5. **A thrown weapon is its own kind.** Equip the hand axe and read
   `item.system.getAttackTypes()`.
   **Observable:** `["melee", "thrown"]` — the throw comes from the weapon's
   profile where the item declares none, and `missile` appears only where the
   item declares it. Attack with
   `attackType: "thrown"`: the axe is marked thrown
   (`flags.acks-extras.thrownAway`) and the post hook fired once.
6. **The Follower Card's overrides are rows.** Open Seam Guard's Follower
   Card, set the attack bonus override three above the shown bonus and a
   target override, and roll the attack from the card.
   **Observable:** the card's throw carries one row for the bonus override's
   difference and one for the target's, labelled as overrides; the actor's
   fields are unchanged.
7. **A player seat.** Repeat step 2 from seat A, as the owner.
   **Observable:** the same rows; the throw runs on the player's own client.
8. **Legacy effect keys.** Create an effect on Seam Hero with the change
   `system.aac.mod` +1 and run the `lib.legacyEffectKeys` check from the
   repair window.
   **Observable:** the finding names the effect; Fix rewrites the key to
   `system.ac.mod` and `system.ac.value` climbs by one. An effect on
   `system.surprise.mod` is reported with no fix offered.
9. **A damage that is not dice.** Find or build the `monster` marked
   `lib/seam-placeholder-damage`, holding one equipped melee weapon whose
   `system.damage.base.formula` is two plain words (`"x y"`); assert that
   formula before the step, since a kept fixture carries whatever the last
   walk left. Open its Follower Card. Rig a hit
   (`CONFIG.Dice.randomUniform = () => 0.025`) and shift-click the weapon's
   attack row, then restore the rig. The warning is once per weapon and text
   in a session, so reload before the step on a seat that has already seen it.
   **Observable:** one attack card posts with its hit and no damage roll, one
   warning names the weapon and its text, and no unhandled rejection is
   recorded. A second hit with the same weapon posts its card with no second
   warning. Without the guard, the hit rejects with a parse error and posts
   nothing.

**Teardown.** `api.sweepTracked()`; delete the chat messages the steps posted
by the ids read back from `game.messages`, and the scene.

## A Judge-only card leaves nothing on a player's seat

Covers `roll-audience.mjs` `postToJudges` and `drawForJudges`, through the
features that post Judge-only cards.

**Fixtures (as GM, each id recorded with `api.track`):**
- A `RollTable` with two results and formula `1d2`.

1. **A card for the GMs.** On the GM seat, in page context:
   `const { postToJudges, drawForJudges } = await import("/modules/acks-extras/scripts/lib/roll-audience.mjs")`,
   then `await postToJudges({content: "<p>test card</p>", rolls: [await new Roll("1d20").evaluate()]})`
   and `await postToJudges({flavor: "plain", rolls: [await new Roll("1d6").evaluate()]})`.
   **Observable:** both messages have `rolls.length === 0` and `whisper` equal
   to the GM ids. On the Player seat, `game.messages.get(id).visible === false`
   for both, and the chat log holds no "privately rolled" line. On the GM seat
   the first card reads "test card" and the second shows a d6 dice box.
2. **A table drawn for the GMs.** `await drawForJudges(table)`.
   **Observable:** one message, flagged with the table, `rolls.length === 0`,
   whispered to the GMs, with the table's result and its dice box in the
   content on the GM seat; `visible === false` on the Player seat.
3. **A feature's card.** Walk one Judge-only path end to end — a formation's
   party search (`docs/formation/TESTING.md`) or a trap zone's trigger.
   **Observable:** the same three facts on its card: no rolls, whispered to the
   GMs, invisible on the Player seat.

**Teardown.** Delete the messages by the ids the steps read back;
`api.sweepTracked()` for the table.

## A secret adventuring throw is posted blind

Covers `patches/adventuring-roll.mjs`, and `withAdventuringConditions` through
it. **Run it from real player seats**: a GM's own throw takes the whisper-to-
self branch and never posts blind, and the system's hook shows a GM the body
of every card.

**Fixtures (as GM, each id recorded with `api.track`):**
- "Secret Thrower", marker `lib/f2-secret-throw`, a `character` the Player seat
  owns, opened on this module's sheet.
- "Judge Thrower", marker `lib/f2-secret-throw-judge`, a `character` no Player
  owns (step 8).

Every throw a player owner makes posts two messages, the public line
(`postNotice`) and the blind post; the steps below read the blind post.

Seat A is the Player seat; seat B is a second player seat that does not own
the character. The Rolls tab's rows are
`[data-action="roll"][data-roll="adv:listening"]`, `adv:searching` and
`adv:climb`. Read a message on a seat with `game.messages.get(id)`: `blind`,
`whisper`, `rolls.length`, `visible`, and
`(await msg.renderHTML()).querySelector(".blindable")`. The skip key is the
one "Conditions on the palette and on a roll" describes. A roll window's Roll
button is `button[data-action="ok"]`; the first `[data-action]` button in the
window is its header's.

1. **A player listens.** On seat A press the Listen row, enter 2 and roll.
   **Observable:** the dialog states the visibility in a line and offers no
   select. Beside the public line, one blind message: `blind === true`, `whisper` equal to the GM ids,
   `rolls.length === 0`. On seat A the card's whole content is `???`: no
   title, no `.blindable`, no success or failure line and no total. On the GM
   seat it
   shows success or failure against the stored target and the dice with a
   `+ 2[Situational]` term. On seat B the blind message has `visible === false`
   and the log holds the public line and no "privately rolled" line.
2. **A player searches with the skip key held.** On seat A,
   `actor.rollAdventuring("searching", {event: {[key]: true}})`.
   **Observable:** no dialog; the same facts as step 1; the Roll it resolves
   to carries the target at `roll.data.roll.target`.
3. **Another throw is the system's.** On seat A press the Climb row.
   **Observable:** the system's dialog with its roll-mode select, and a card
   posted under the mode chosen there.
4. **The Judge throws.** On the GM seat, step 2's call for the same actor.
   **Observable:** the public line posts too, since a player owns the actor;
   the other message has `blind === false` and `whisper` that GM's id alone,
   and on seat A `visible === false`.
5. **A condition reaches it.** With a condition whose figure moves a throw on
   the character (the fixtures of "Conditions on the palette and on a roll"),
   repeat step 2.
   **Observable:** the GM's card states the moved target, the roller is told
   which condition applied, and `system.adventuring.searching` reads its
   stored number afterwards.
6. **The Follower Card's own target.** Give the character an `ability` item
   named Adventuring: the card draws its adventuring panel for an actor
   carrying one. Open the character on the Follower Card on seat A
   (`new CONFIG.Actor.sheetClasses.character["acks-extras.FollowerCardSheet"].cls({document: actor})`),
   set `flags.acks-extras.fcOverrides.adventuring.listening` to a number the
   actor does not store, and press
   `[data-action="fcRollAdventuring"][data-skill="listening"]`.
   **Observable:** a blind card against that number; the actor's stored target
   is unchanged.
7. **Dice So Nice.** On seat A, stand a stub in:
   `game.dice3d = {showForRoll: (...a) => (window.__dsn ??= []).push(a)}`, and
   repeat step 2.
   **Observable:** the call's fourth argument is the GM ids and its fifth is
   `true`; the message carries no `sound`. Delete the stub.
8. **The public line, from two player seats and the GM seat.** Repeat step 2
   on seat A, with seat A's chat mode set to a private one.
   **Observable:** two messages, in this order. The first is public (no
   `whisper`, `rolls.length === 0`), speaker the character, a card titled with
   its name, the system's own label for the throw (`ACKS.adventuring.searching`)
   as subtitle and the note "Rolled for the Judges.",
   with no figure and no success or failure word; it is `visible` on seats A
   and B and on the GM seat, whatever mode seat A's selector holds. The second
   is step 1's blind message: seat A's log shows its `???` stub beside the
   line, seat B's shows the line alone (`visible === false` for the blind
   message), the GM seat's shows both. Then, on the GM seat, throw for "Judge
   Thrower". **Observable:** one message, the whispered post of step 4, and no
   line on any seat.

**Teardown.** `api.sweepTracked()`; delete the chat messages the steps posted
by the ids read back from `game.messages`.

## The repair tool

Covers `repair-logic.mjs` and `repair.mjs` (the registry, scan → fix → rescan,
the report), `apps/repair-app.mjs`, the settings menu and the macro, and every
shipped check a create-and-destroy fixture can reach. `lib.strandedCoin` needs
an actor the world cannot load, which no fixture here can make. Walk it only
in a scratch world, and otherwise report it as not exercised; offline,
`tools/test-repair-checks.mjs` holds what its scan lists for such an actor,
against stand-in collections.

The scan reads the whole world, so a shared world shows other sessions' rows.
**Tick only the rows that name your own fixtures.**

**Drive notes (learned live):**
- **A create keeps its `system` fields.** The system's actor create
  (acks 14.2.0) adds `system.isNew` beneath creation-time `system` data, and
  `api.create` goes through it. A place that stores `sceneUuid` `""` was
  created without one, and scans clean.
- **The clothing declaration hooks refuse the disagreeing items.** Every
  `preCreateItem` and `preUpdateItem` entry whose function source contains
  `clothingDeclarationPatch` keeps an item's two halves together. Detach them
  in your own client with `Hooks.off(name, id)`, create the three clothing
  fixtures, and restore them with `Hooks.on` straight after.
- **Never reload between building the fixtures and step 3.** The ready-time
  sweeps repair or delete fixtures at load: the henchmen references, the vault
  sweep, the empty-place prune and the orphan-marker sweep. The walk then
  proves nothing.
- **A backgrounded pane lays out at 0×0,** so coordinate and ref clicks miss.
  Call `.click()` on the real controls in page context:
  `button[data-key="acks-extras.repairTool"]` in the settings window, and
  `[data-action="scanAll"]`, `input[data-pick]` and
  `[data-action="fixSelected"]` in the tool.

**Fixtures (as GM, each id recorded with `api.track`):**
- "Repair Hero", a `character` the Player seat owns. Its
  `system.henchmenList` holds one id no actor has.
- "Repair Sword", a world `weapon`. On Repair Hero, four embedded `bundle`
  items, made with `createEmbeddedDocuments`, because the sheet's drop no
  longer embeds one:
  - "Repair Sword ×3", whose one `system.itemList` row points at Repair Sword
    with `quantity` 3. This is the shape a market purchase left (`git show
    7655412:scripts/markets/engine/trade.mjs`).
  - "Repair Kit", whose one row names a world item that was created and then
    deleted, under a name no library item carries.
  - "Repair Half", half unpacked: beside it on Repair Hero, a copy of Repair
    Sword flagged `flags.acks-extras.unpackedFrom` with Repair Half's id.
  - "Repair Journal", stopped between its two writes. Its
    `flags.acks-extras.unpack` is `{merged: true, creates: [...]}`, where the
    two item sources are each stamped `flags.acks-extras.unpackedFrom` with
    Repair Journal's own id, so the flag is set by an update once that id
    exists.
- Also on Repair Hero, the gold `money` item the system gave it, updated to a
  nonzero `system.quantitybank`.
- "Repair Brute", a `monster` carrying one `money` row with a carried count
  and a nonzero `system.quantitybank`.
- "Repair Rider", a `character` flagged `flags.acks-extras.attachedTo =
  {uuid: "Actor.<16 characters no actor has>", role: "rider"}` and
  `flags.acks-extras.mount = "Actor.<the same>"`.
- "Repair Place", an `acks-extras.location` whose `system.sceneUuid` is
  updated to a scene uuid that does not exist.
- "Repair Scene", a scene created with `active: false`, so that no client
  starts drawing it, and flagged `flags.acks-extras.location` with an actor
  uuid that does not exist. On it, a token of Repair Hero flagged
  `flags.acks-extras.shadowFor` with a formation id no formation has.
- "Repair Vault", an `acks-extras.location` flagged
  `flags.acks-extras.storage.vaultOf` with an actor uuid that does not exist.
- Three world items, built with the declaration hooks detached:
  - "Repair Coat", an `item` flagged `flags.acks-extras.baseType =
    "clothing"`, whose `system.subtype` is `item`.
  - "Repair Cloak", an `item` flagged `baseType = "gear"`, whose
    `system.subtype` is `clothing`.
  - "Repair Armour", an `armor` item flagged `baseType = "clothing"`.

1. **A scan writes nothing.** Arm an observer on the create, update and delete
   hooks of Actor, Item, Scene, Token, Setting and ChatMessage, recording only
   calls whose `userId` is your own. Open **Configure Settings → ACKS II —
   Extras → Repair this world** and press **Scan all**.
   **Observable:** every fixture has its row under its check:
   - four bundles: Repair Kit has no tick box and names its missing good, and
     Repair Journal reads "Partly unpacked. Fixing finishes it.";
   - the henchmen list, the attachment and the mount flag, the place link, the
     scene flag, the shadow, and the banked coin of both actors, Repair Brute's
     reading "Banked, with no vault to go to";
   - the orphan vault, marked report only, with no tick box and a line
     pointing at the place's Storage tab;
   - the three clothing items, where Repair Armour names its document type by
     its label.

   The observer holds nothing.
2. **Fix.** Tick your fixtures' fixable rows and press **Fix selected**, then
   confirm.
   **Observable:** one card, whispered to the GMs, lists every ticked row as
   fixed. `api.track` it; it is the newest message whose content links your
   fixtures' uuids. Then check each fixture:
   - Repair Hero carries no `bundle` except Repair Kit. It has three Repair
     Sword copies stamped with the purchase bundle's id, exactly one copy
     stamped with Repair Half's id, and Repair Journal's two copies with
     Repair Journal gone. Its henchmen list is empty.
   - Repair Rider has neither flag.
   - Repair Place's `sceneUuid` is `""`.
   - Repair Scene has no `location` flag and no shadow token.
   - Repair Coat's subtype is `clothing`, Repair Cloak's is `item`, and Repair
     Armour has no `baseType`.
   - Repair Hero's banked coin is in a vault. `api.track` the vault, read
     back as the provider whose `vaultOf` is Repair Hero's uuid.
   - Repair Brute's banked count has joined its carried count on the same
     row, `system.quantitybank` is 0, and no vault was made for it.
3. **The rescan decided.** Press **Scan all** again.
   **Observable:** none of the fixed rows is listed, and Repair Kit and Repair
   Vault still are.
4. **A second fix is a no-op.** In page context, `await
   api.repair.fix("lib.embeddedBundles", [<Repair Sword ×3's old uuid>])`.
   **Observable:** the key is in `gone`, `fixed` and `failed` are empty, and no
   card is posted.
5. **Layout and type size.** Size the window to 480×320, then re-render it.
   **Observable:** the body scrolls, the footer stays pinned, `.window-content`
   itself does not scroll, and the body keeps its scroll position across the
   re-render.

   Raise the type knob, then close and reopen the window. A window that is
   already open keeps its old sizes in the pane.
   **Observable:** the body text, the hints and the window's own buttons all
   grow with the knob.
6. **The player seat.** Join as Player from the capture driver's own browser
   (`connect({ user: "Player" })`). Pane tabs share one session, so a pane
   join demotes the GM.
   **Observable:**
   - the settings window has no **Open the repair tool** button;
   - running *Repair This World (GM)* warns that only a GM can repair the
     world, and no window opens;
   - `api.repair.open()` returns null;
   - `api.repair.scan()` and `api.repair.fix()` both reject.

**Teardown.** `api.sweepTracked()`. Deleting Repair Hero takes its bundles,
copies and coin with it. The shadow token went with the fix, so it sweeps as
missing.

## The hit-point tool

Covers `hp-logic.mjs`, `hp.mjs`, `apps/hp-app.mjs`, the Tokens-layer button,
the macro, and `api.lib.hp`. The party sheet's entry point, and a member inside
the party token, are formation's recipe "An unlinked member's own hit points"
(docs/formation/TESTING.md). Walk it after this one.

**Drive notes:**
- **`system.hp` may ride the create.** The system's actor create keeps
  creation-time `system` data (the repair recipe's first drive note).
- **An unlinked monster token rolls its own hit points when it is placed,**
  while the system's `autoRollMonsterHP` setting is on. The world actor's 8
  of 8 does not reach it. Write each token's own with
  `token.actor.update({"system.hp.max": 8, "system.hp.value": 8})` after
  placing it.
- **A batch creation can come back in another order.** Pick the tokens
  `createEmbeddedDocuments` returns by name, never by position.
- **Press the Tokens-layer button through the DOM,**
  `document.querySelector('[data-tool="acksHitPoints"]').click()`, with the
  Tokens layer active. Calling the tool's `onChange` cannot show a
  double-fire, which is how a `button: true` tool fails.
- **The window's controls submit on `change`.** Set a value, then dispatch
  `new Event("change", {bubbles: true})` on the control. Read the next
  render's state from `_prepareContext` (`.claude/rules/live-testing.md`,
  driving techniques).
- **The report is the newest chat message after Apply.** Read it back at once
  and `api.track(id, "ChatMessage")` it. The window returns nothing that names
  it.

**Fixtures (as GM, each id recorded with `api.create` or `api.track`):**
- "HP Scene", created with `active: false`, `ownership.default` OBSERVER, and
  viewed with `scene.view()`.
- "HP Hero", a `character` with `prototypeToken.actorLink: true` and hit
  points 10 of 10, with two tokens on HP Scene.
- "HP Goblin", a `monster` with `prototypeToken.actorLink: false` and hit
  points 8 of 8, with two tokens on HP Scene named "HP Goblin A" and "HP Goblin
  B", each token's own hit points then written to 8 of 8.
- "HP Cart", an `acks-extras.vehicle`, with a token on HP Scene.
- "HP Guards", an `acks-extras.group` made a stack of HP Goblin with
  `api.lib.groups.setPrototype(guards, goblin, {count: 3})`. Nothing is
  deployed yet.

1. **Rows from the selection.** Select both HP Hero tokens, both goblins and
   the cart, and press the Tokens layer's **Adjust hit points**.
   **Observable:** one window, with rows HP Hero (once), HP Goblin A, HP
   Goblin B, and HP Cart. HP Cart is unticked and reads "A vehicle. Adjust it
   on its own sheet." The footer reads 3 of 4 ticked.
2. **A formula, rolled once each, and a half.** Type `2d6`, choose **Once for
   each**, set HP Goblin B's multiplier to ×½, and press **Apply**.
   **Observable:**
   - While the amount is a formula, the After column reads "?".
   - The new card is whispered to the GMs and carries no rolls. It has a row
     per target, with "before → after" and the amount, and "×½" on HP Goblin
     B's row.
   - HP Hero's world actor lost its row's amount. Each goblin token's actor
     lost its own amount, HP Goblin B's halved and rounded up. The HP Goblin
     world actor still reads 8 of 8, and HP Cart is unchanged.
3. **Heal, set, an own amount, and Stop at 0.** Heal `100`: before you apply,
   the After column previews each maximum, and after you apply, each row is at
   its maximum. Set to `3`, with an own amount of `-2` on HP Goblin A. Then
   clear that own amount, which a row keeps until it is cleared, tick **Stop at
   0**, and damage `5`.
   **Observable:** after the set, HP Hero and HP Goblin B read 3 and HP Goblin
   A reads −2. After the damage, HP Hero and HP Goblin B read 0 and HP Goblin A
   is still −2.
4. **Undo.** Press **Undo last**.
   **Observable:** HP Hero and HP Goblin B read 3 again and HP Goblin A still
   reads −2. A "Hit Points Restored" card is whispered to the GMs, and Undo is
   disabled until the next change.
5. **Down, and Mortal Wounds.** Untick Stop at 0 and damage `5`.
   **Observable:** the card rows of HP Hero and HP Goblin B say Down, and HP
   Goblin A's, already below 0, does not. Under Last change, HP Hero alone has
   a **Mortal Wounds** button, because the goblins are monsters.
   Pressing it opens the system's own Mortal Wounds window. Close that window
   without rolling.
6. **Shown to players.** Tick **Show the report to players** and heal `1`.
   **Observable:** the card has no whisper list, and the Player seat (step 9)
   sees it.
7. **A stack.** In page context, `api.lib.hp.open({actors: [guards]})`.
   **Observable:** one HP Guards row, unticked, reading "A group. Deploy it and
   adjust its members on the map."

   Deploy two bodies with `api.lib.groups.deploy(guards, scene, {count: 2})`,
   `api.track` each returned token, and `api.track` the stack's
   `template.uuid` if it names an actor that is not HP Goblin. Then open the
   tool on HP Guards again.
   **Observable:** a row per body, under the body's token name. Damage `1`,
   and each body token's actor loses 1 while HP Guards is unchanged.
8. **Layout and type size.** Size the window to 480×320, then re-render it.
   **Observable:** the body scrolls, the footer with Apply stays pinned, and
   the body keeps its scroll position across the re-render. Raise the type
   knob, then close and reopen the window: the rows, the controls and the
   footer buttons all grow with it.
9. **The player seat.** Join as Player from the capture driver's own browser
   (`connect({ user: "Player" })`).
   **Observable:**
   - The Tokens controls have no **Adjust hit points** button.
   - Running *Adjust Hit Points (GM)* warns that only a GM can adjust hit
     points, and no window opens.
   - `api.lib.hp.open()` returns null.
   - `await api.lib.hp.adjust({actors: [<HP Hero>]}, {amount: 1})` returns
     null, and HP Hero's hit points do not change.
10. **First rendered in a detached window.** As GM, take the window's class
    from an open one, `api.lib.hp.open({actors: [<HP Hero>]}).constructor`,
    and close it. Detach HP Cart's sheet ("A long window title stays on one
    line", drive notes), then
    `cartSheet.renderChild(new Cls({from: {actors: [<HP Hero>]}}))`. With real
    input in the popup, click the amount, select all, type `7` and press Tab,
    then click **Show the report to players**.
    **Observable:** the window's root reads `instanceof HTMLElement` false.
    The After column reads HP Hero's hit points less 7, and the box is still
    ticked after the render its click caused. A capture listener for `change`
    on the root reads `event.target instanceof HTMLInputElement` false for
    both events, so a guard written that way would have dropped them.

**Teardown.** `api.sweepTracked()`. The scene takes every token on it with
it, the body tokens included, so those sweep as missing.

## A token created again under its own id

Covers `installRecreatedHitPoints` and `recreatedHitPointsPatch` (MODEL.md,
"The hit-point tool"). Driven by a script over the capture driver, from the
Gamemaster and from the Assistant Gamemaster, each on its own port; no walk in
`tools/live` covers it. The system's `autoRollMonsterHP` must be on.

**Fixtures**, each `api.create()`d or `api.track()`ed:
- Scenes A and B, the arrival and the departure: docs/formation/TESTING.md,
  "A teleport between scenes".
- "Soldier", a `monster` with `prototypeToken.actorLink: false`, then
  `system.hp` written by an update (`hd` 2d8, 9 of 9).
- A group of Soldiers with two bodies deployed on A: "A group body moved
  between scenes", below.
- "Hireling", a `monster` like Soldier at 6 of 6, dropped on a hand-created
  party actor's sheet, with the party token on A, then detached
  (docs/formation/TESTING.md, "A detached member moved between scenes"). Track
  the token the member's `deployedTokenId` names.
- A loose token of Soldier on A, created from plain data.

**Drive mechanics.**
- Arm a `preCreateToken` observer on the seat that runs each create. Record
  `options.keepId`, `options.isUndo`, `data.delta.system.hp`, and
  `tokenDoc.delta._source.system.hp`. It is registered after lib's hook, so the
  last figure is what the token will store.
- Wound each token with `token.actor.update` to a value below a maximum of 13.
  A roll sets the value and the maximum alike, so it cannot pass for a wound.
- Read a delta that matched its actor's maximum as sparse: a member wounded to
  2 of 6 carries only `{value: 2}`.
- A teleport views the destination for the seat that moved. View A again
  before cutting there.
- Cut: control the token, `canvas.tokens.copyObjects({cut: true})`, view B,
  `canvas.tokens.pasteObjects({x, y})`, whose return is the pasted documents.
  A copy is the same without `cut`. Undo: delete a token while viewing its
  scene, then `canvas.tokens.undoHistory()`; it returns the token re-created
  under the same uuid.
- Place from plain data, `scene.createEmbeddedDocuments("Token", [{actorId,
  actorLink: false, x, y}])`. Core's own actor drop (`getTokenDocument`, then
  `create`) leaves the delta empty, and the system does not roll it at all.

1. **A moved body keeps its wounds.** Wound the two bodies to 1 and 0 of 13
   and teleport each from the seat under test (the group recipe's steps 1 and
   2).
   **Observable:** each arrival reads its body's figures. The observer saw
   `keepId: true` and the data holding them.
2. **A moved member keeps its wounds.** Wound the hireling's token to 2 of 6
   and teleport it, then press its detach control again.
   **Observable:** the arrival reads 2 of 6, and after the recall the stash's
   `tokenData.delta.system.hp` reads 2 of 6.
3. **Cut and paste between scenes.** Wound the loose token to 1 of 13, cut it
   on A and paste it on B.
   **Observable:** 1 of 13, with `keepId: true`.
4. **A copy is a new creature.** Copy the pasted token and paste it on B.
   **Observable:** no `keepId`, and the copy reads a roll while its data held
   1 of 13.
5. **An undone deletion.** Delete the pasted token and undo.
   **Observable:** 1 of 13, with `keepId` and `isUndo` true.
6. **A placement rolls.** Place a Soldier on B from plain data.
   **Observable:** no `keepId`. The data held no hit points and the token
   reads a roll.
- Unfixed, every arrival in steps 1, 2, 3 and 5 read a roll, and the recall
  stashed the member's.

**Teardown.** `api.sweepTracked()`. The originals the teleports and the cut
deleted, and the arrivals the recalls deleted, sweep as missing. The detach
and the recall post chat cards: read each card's id back right after the
gesture that posted it and `api.track(id, "ChatMessage")` it.

## A deployed body's hit points

Covers `KEEP_HIT_POINTS_OPTION` as `deploy` passes it (MODEL.md, "The
hit-point tool"). Driven by a script over the capture driver, from the
Gamemaster and from the Assistant Gamemaster, each running every create from
its own seat; no walk in `tools/live` covers it. The system's
`autoRollMonsterHP` must be on.

**Fixtures**, each `api.create()`d or `api.track()`ed:
- Scene A.
- "Soldier", a `monster` with `prototypeToken.actorLink: false`, then
  `system.hp` written by an update (`hd` 2d8, 9 of 9).
- A group with one stack of Soldier, three strong
  (`acksExtras.lib.groups.addStack(group, soldier, {count: 3})`). The stack's
  template is Soldier itself, so `deploy` mints no base actor; track
  `stackOf(key).template.uuid` if it differs.
- Every token `deploy` returns, a plain placement, and a pasted copy.

**Drive mechanics.**
- Arm the `preCreateToken` observer of "A token created again under its own
  id" on the seat that deploys, and wrap the system's
  `CONFIG.Actor.documentClass.prototype.rollHP` there to record each roll's
  total. A roll can land on the record's own figures (seen: data 12 of 12,
  roll 12). Only the wrap tells that from a kept record.
- A fresh body's record exists only after `deploy` has materialized it, and
  `deploy` writes no record's delta: read the roster after the deploy.
- Recall with `acksExtras.lib.groups.recall(group)`. The deployed tokens it
  deletes sweep as missing.

1. **A fresh deploy.** Deploy two bodies onto A.
   **Observable:** each arrival reads its record's hit points. The observer
   saw `acks-extras.keepHitPoints: true` and no `keepId`. The wrap saw one
   roll per body.
2. **A wounded body deployed again.** Wound the first body to a value of 1,
   leaving its maximum, recall the group, then deploy two again.
   **Observable:** the recall reports no casualty, the record reads 1 of its
   maximum, and its arrival reads the same. The other body reads its record.
3. **A placement rolls.** Place a Soldier on A from plain data.
   **Observable:** no option, and the token reads the wrap's roll.
4. **A copy rolls.** Control a deployed body on A, `copyObjects()`, then
   `pasteObjects({x, y})`.
   **Observable:** no option, and the copy reads the wrap's roll.
- Unfixed, every arrival in steps 1 and 2 read the wrap's roll.

**Teardown.** `api.sweepTracked()`.

## A long window title stays on one line

Covers the design system's heading rule (`vendor/acks-design/base.css`,
HEADINGS) where it meets core's window header, and the title rule that
answers it (`vendor/acks-design/foundry.css` § 2). Nothing offline sees it:
the fault is a cascade result, and the suite has no cascade. Steps 5 to 10
cover the hover that shows a cut-short title whole (`window-title.mjs`):
`tools/test-window-title.mjs` holds its guards against a stand-in manager, and
only a real pointer on a real header proves the rest. Step 10 is also the
walk for `elementOf` (`util.mjs`), which every render hook takes its root
through: `tools/test-lib.mjs` holds its cases against stand-ins from a second
realm, and only a window first rendered in a detached one proves the hooks.
Steps 11 to 13 cover the look, theme and type-size pins on a detached page
(`client-pins.mjs`): `tools/test-lib.mjs` holds the writers against stand-in
pages, and only a second document that core itself copies into proves the two
agree. Step 14 covers core's own mark on that page, which the same file
keeps: the suite holds the watch against a stand-in window, and only core's
own pass over a real page proves the watch answers it.

**Drive notes:**
- **Count lines from a `Range`.** Select the title's contents and count the
  distinct `top`s of `getClientRects()`. The header clips a wrapped title to
  its own height, so a screenshot shows two lines where there are three.
- **Take `app.element` as it is.** A sheet's root is a `<form>`, and a form
  indexes its controls: `app.element[0]` is the first input, not the root.
- **The character sheet and the item sheet cannot show this.** Both clip
  their title to a 1px box.
- **Construct the system's monster sheet.** The world's default for a monster
  is this module's follower card. The system's own is
  `Object.values(CONFIG.Actor.sheetClasses.monster).find((r) => r.id.startsWith("acks.")).cls`,
  built with `{document: actor}`. Under `sheetStyle` `full` its root carries
  `acks-ui` from the render hook, and its own `classes` do not name it. Keep
  the instance and close it yourself.
- **A window refuses a width below its minimum.** The system's sheet stays
  900px wide when asked for 420.
- **Give the two dialogs a title of about 66 characters.** The unclassed
  dialog sets its title in core's smaller face: one of 58 characters shows
  whole there at 420px. One of 66 truncates there, and shows whole on the
  dressed dialog at 1100px.
- **Raise the type size in this client alone.**
  `document.documentElement.style.setProperty("--acks-fs-base", "18px")` pins
  the `fontScale` setting's maximum without writing the setting. Close the
  windows and open them again before measuring; `removeProperty` restores the
  default.
- **Centre against the header's box.** Core's header has a 1px bottom border
  and this module's dress has none, so on a core window the title and the
  controls read −0.5 against the box, and on a dressed one they read 0.
- **Hover with real input.** Attach a second DevTools session to the page
  (`Target.attachToTarget` on the `/game` page target, `flatten: true`) and
  send it `Input.dispatchMouseEvent`: `mouseMoved`, `mousePressed`,
  `mouseReleased`, and for a drag `mouseMoved` with `buttons: 1` between the
  two. A `PointerEvent` dispatched from script reaches the title's listeners
  and skips the browser's hit test, and the hit test is what says a hidden
  title takes no pointer. A listener that records `event.isTrusted` tells the
  two apart.
- **Park the pointer and clear the tray before each hover.** Move the pointer
  to bare canvas, wait out the manager's half second, clear
  `ui.notifications`, and check that `document.elementFromPoint` at the
  title's centre returns the title. A toast over a window near the viewport's
  top takes the hover, and the result then reads as a title that did not
  answer.
- **Read the tooltip off the manager.** `game.tooltip.element` is the element
  it shows for, and `game.tooltip.tooltip` carries the class `active` while it
  shows. The tooltip keeps its last text and position after it hides, so
  neither says one is up.
- **Sample on both sides of the delay.** Nothing at 250ms, showing at 950ms,
  still showing 250ms after the pointer leaves, gone by 1150ms. Let the page
  go quiet before the first hover: after a reload, or after opening several
  sheets, the delay's timer waits on the thread and the tooltip is late, not
  absent. A `longtask` `PerformanceObserver` says when the page is quiet.
- **The probe's `truncated` is coarser than the watch.** Its 1px allowance
  reads false until the text is 1.5px over, and the watch answers from the
  first fraction of a pixel. Set a width to a fraction through
  `app.element.style.width`.
- **A detached window is its own page.** After core's Detach control the
  window is in a popup with a page target of its own (`/detached/index.html`).
  Attach a session to that target and send the pointer there, in the popup's
  viewport coordinates. State is still read from the main page:
  `app.element.ownerDocument` is the popup's document.
- **Detach from script with a user gesture.** `app.detachWindow()` opens the
  popup with `window.open`. Evaluate it on the second session with
  `Runtime.evaluate` and `userGesture: true`, which the popup blocker lets
  through.
- **First rendered in a popup is `parent.renderChild(app)`.** The parent is a
  window already detached. Nothing in core, the system or this module renders
  an ACKS window that way, so the walk does it by hand. The known positive is
  `app.element instanceof HTMLElement === false`. A window detached after it
  rendered reads true there, and proves nothing about the hooks.
- **Ask `instanceof` of an element something holds.** The answer belongs to
  the script object, and an element nothing holds may be given a new one
  between two readings. `app.element` is held by its application.
- **Widen the popup before a press.** It opens at its parent's size, and a
  header control of a wider sheet sits off the page: a press there lands on
  nothing and reads as a dead control. `Emulation.setDeviceMetricsOverride` on
  the popup's session sets its viewport, and `elementFromPoint` in the popup's
  document says whether the control is under the point.
- **`detachWindow()` resolves before the window has moved.** Core queues the
  move behind the render it awaits. Poll until
  `app.element.ownerDocument !== document` and
  `foundry.applications.detached.windows.has(app.id)`.
- **Read a page's pins off its own document.**
  `foundry.applications.detached.windows` maps an id to `{window}`. The pins
  are `data-acks-look` and `data-acks-theme` on
  `window.document.documentElement`, its inline `--acks-fs-base`
  (`style.getPropertyValue`), and `acks-lib-sheet-theme` on
  `window.document.body`. Compute a window's styles with its own page's
  `getComputedStyle`, `el.ownerDocument.defaultView`. Leave `body.detached`
  out of a comparison with the main page: it is core's, and the main page
  never has it.
- **Core's interface pass is
  `game.configureUI(game.settings.get("core", "uiConfig"))`.** After the
  driver's `api.compose()`, call `ui.hotbar.render({force: true})` first.
  `compose()` closes core's own interface too, and the pass resizes the
  hotbar, so it throws on the element that is gone.
- **Change a setting while a page opens.** For one detach, wrap
  `copyAttributes` on `Object.getPrototypeOf(foundry.applications.detached)`.
  When it is handed a `<body>` of another document, put the original back and
  call `game.settings.set`: a client setting's `onChange` has run by the time
  `set` returns. The new window joins `detached.windows` only after that.
- **A closed window stays listed for a second.** `window.closed` is true, the
  entry is still in `detached.windows`, and its `document` still answers. The
  closed document's own attributes say whether anything wrote to it.
- **Drive Configure Settings with keys.**
  `game.settings.sheet.render({force: true})` opens it. The module's tab is
  `nav.tabs button[data-action="tab"][data-tab="acks-extras"]`, a control is
  named `acks-extras.<key>`, and Save is
  `footer.form-footer button[type="submit"]`. A `<select>` focused from
  script moves one option for each `ArrowDown` or `ArrowUp`. The type size is
  a `range-picker`, and its `input[type="range"]` moves half a pixel for each
  `ArrowRight`. Send a key as
  `Input.dispatchKeyEvent`, `rawKeyDown` then `keyUp`. The walk had
  `Emulation.setFocusEmulationEnabled` on, and was not tried without it. The
  window closes on Save.
- **The three settings are this browser's alone.** They are client settings,
  kept in the driver's own profile, and changing them moves no other seat.
- **Read core's mark in the evaluation that runs the pass, and again after
  it.** `body.classList.contains("detached")` straight after
  `game.configureUI(...)` reads what core's write left. Read it again in the
  `then` of `Promise.resolve()` returned from that evaluation: the watch has
  answered by then.
- **What a page shows without the mark, with the watch in place.** Take the
  class off and read in one evaluation. `getComputedStyle` and
  `getBoundingClientRect` lay the page out as it stands at that moment, and
  the watch answers once the evaluation returns.
- **Make a page taller than 850px to see core's size cap.** Without the mark
  core caps a window at the whole viewport in one 850px high or less, and at
  one and a half hotbar heights short of it in a taller one, so only a taller
  page shows the cap. `Emulation.setDeviceMetricsOverride` on the popup's
  session (800 by 1000 here) resizes the page, and core's resize listener
  there sets a resizable first window to the page's size.
  `Emulation.clearDeviceMetricsOverride` puts the page back.
- **Core's Configure Interface.**
  `new foundry.applications.settings.menus.UIConfig().render({force: true})`
  opens it, with the id `ui-config`. A control is named
  `core.uiConfig.<path>`. The fade speed is a `range-picker` whose
  `input[type="range"]` moves 50ms for each `ArrowRight`, and each step
  previews by running core's pass: the main `<body>`'s inline
  `--ui-fade-duration` then reads the previewed speed. The header's
  `[data-action="close"]` closes it unsaved, which runs the pass again with
  the stored configuration. `core.uiConfig` is a client setting too.
- **Flip the browser's colour scheme.** `Emulation.setEmulatedMedia` with
  `features: [{name: "prefers-color-scheme", value: "light"}]` on the main
  page's session, and an empty `features` to release it. Core answers each
  change with a pass that is handed no configuration, and the main
  `<body>`'s `--ui-fade-opacity` reads `undefined` until a pass with the
  stored one has run.

**Fixtures (each id recorded with `api.create`):** an `acks-extras.vehicle`
named with an invented phrase of about 45 characters, and a `monster` and an
`acks-extras.marketReport` item named with one of about 85. For steps 7 and 8,
a `character` owned by every seat (`ownership: {default: 3}`) holding an
`item` of `system.quantity` 6 named with one of about 70, and a plain
world `item`. For step 10, a second `acks-extras.vehicle`, a second `monster`
and two more `character`s, each named with the 85-character phrase. For steps
11 to 14, three `acks-extras.vehicle`s under any name.

**The probe.** Run it on a heading element. A window's title is
`app.element.querySelector(":scope > .window-header .window-title")`.

```js
(h) => {
  const range = document.createRange();
  range.selectNodeContents(h);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0);
  return {
    whiteSpace: getComputedStyle(h).whiteSpace,
    lines: new Set(rects.map((r) => Math.round(r.top))).size,
    truncated: h.scrollWidth > h.clientWidth + 1,
  };
}
```

1. **Five windows at 420px.** Open the vehicle's sheet and the monster's,
   render the system's monster sheet, and render two `DialogV2`s whose
   `window.title` is a few words followed by the 45-character phrase: one with
   `classes: ["acks-ui", "acks-extras", "acks-extras-scroll"]`, one with no
   classes. `setPosition({width: 420})` on each and probe each title.
   **Observable:** all five read
   `{whiteSpace: "nowrap", lines: 1, truncated: true}`. The unclassed dialog
   is core's own behaviour, and the other four match it. A wrapped title reads
   `whiteSpace: "normal"` and two or more lines.
2. **Widened.** `setPosition({width: 1100})` on each.
   **Observable:** every title still reads one line. The vehicle's and both
   dialogs' read `truncated: false`, the whole title showing.
3. **A heading in a window's body still wraps.** Open the market report and
   probe `.acks-extras-markets-report-title`, the item's name set as a heading
   in the sheet's body.
   **Observable:** `whiteSpace: "normal"` and more than one line.
4. **The title sits on the header's centre line.** Run the centring probe on
   the five windows of step 1. Then raise the type size, open the five windows
   fresh and run it again.

   ```js
   (app) => {
     const header = app.element.querySelector(":scope > .window-header");
     const h = header.querySelector(".window-title");
     const mid = (el) => {
       const r = el.getBoundingClientRect();
       return (r.top + r.bottom) / 2;
     };
     const off = (el) => Math.round((mid(el) - mid(header)) * 10) / 10;
     const range = document.createRange();
     range.selectNodeContents(h);
     const line = Math.max(...[...range.getClientRects()].map((r) => r.bottom));
     const cs = getComputedStyle(h);
     return {
       margins: `${cs.marginTop} ${cs.marginBottom}`,
       title: off(h),
       controls: [...header.querySelectorAll(".window-icon, .header-control")]
         .filter((el) => el.getClientRects().length)
         .map(off),
       past: Math.round((line - header.getBoundingClientRect().bottom) * 10) / 10,
     };
   }
   ```

   **Observable:** at both sizes the four `acks-ui` windows read
   `margins: "0px 0px"`, a `title` of 0, every entry of `controls` 0, and a
   negative `past`: the title's line ends inside the header. The unclassed
   dialog reads −0.5 for `title` and for each control. A title that takes the
   heading rule's margins reads `margins: "24px 8px"` and a `title` of 8, and
   at 18px its `past` is 3: the line's box ends below the header's edge,
   though the capitals' ink does not.
5. **A cut-short title shows whole on a hover.** With the five windows of
   step 1 at 420px, rest the pointer on each title for a second and move it
   away. Widen each to 1100px and do the same, then set the vehicle's sheet
   back to 420px and hover it once more. On the dressed dialog, hover the
   header 13px above the title's centre as well.
   **Observable:** at 420px the four `acks-ui` windows show nothing 250ms in.
   At 950ms `game.tooltip.element` is the title, the tooltip's text is the
   title's `textContent`, its bottom edge is 5px above the title's box, and
   the title has no `aria-describedby`. It is gone within 1150ms of the
   pointer leaving. The unclassed dialog shows nothing. At 1100px the
   vehicle's sheet and the dressed dialog show nothing, and the monster's two
   windows, still cut short, still answer. Back at 420px the vehicle's sheet
   answers again with no render in between. The header above the title's line
   hit-tests as the header, and shows nothing.
6. **The title is still the handle.** On the dressed dialog, with its tooltip
   showing, press on the title, drag 120px right and 70px down, hold for a
   second, release, and leave the pointer where it is. Then start a fresh
   hover, press 150ms into it and hold. Then double-click the vehicle sheet's
   title.
   **Observable:** the tooltip is gone 60ms after the press. `app.position`
   has moved by the drag. Nothing shows while the button is held. Half a
   second after the release the tooltip is back: the title logged a fresh
   `pointerenter`. The early press shows nothing while it is held, and nothing
   after its release. The double click minimizes the sheet, and its title, cut
   short at the minimized width, answers a hover.
7. **What stays silent, and where the tooltip sits.** Open the character's
   sheet and the plain item's.
   **Observable:**
   - On both, `document.elementFromPoint` at the title's centre returns the
     sheet's own band, a listener on the title records no pointer event, and
     nothing shows. The same with each minimized.
   - `game.settings.set("acks-extras", "look", "core")`: the follower card's
     root wears neither dress class, its title is still cut short, and nothing
     shows. Set back, it answers again with no render in between.
   - `sheetStyle` `palette`: the system's monster sheet wears `acks-palette`
     and narrows to 420px. Its title is cut short and answers.
   - The dressed dialog at `top: 0`: the tooltip starts 5px below the title.
     At `top: 430` it ends 5px above. At no position does it overlap the
     title.
   - Rest on the dialog's close button until its tooltip shows, then move
     onto the title: the title's tooltip replaces it at once and is still up a
     second later.
   - With the type size at 18px, a dialog opened fresh answers at 420px.
   - A touch held on the title for a second (`Input.dispatchTouchEvent`,
     `touchStart` then `touchEnd`): the title logs `pointerenter` and
     `pointerdown` together, and nothing shows.
   - Close the dressed dialog from script while its tooltip shows, the
     pointer left where it is. Over bare canvas the tooltip is gone within
     600ms; closed 200ms into a hover, nothing shows at all. Over another
     window, what lies beneath takes the pointer within a frame and may show
     a tooltip of its own: the observable there is that the closed title's
     text is not up.
   - A middle press on the title while its tooltip shows: the tooltip goes,
     and the page holds no `.locked-tooltip`.
   - While a tour's step shows (a `foundry.nue.Tour` of one step, started,
     its overlay set to `pointer-events: none` so the pointer reaches the
     title), a long hover on a cut-short title leaves the tooltip the tour's:
     it keeps the class `tour` and the step's text. After `tour.exit()` the
     title answers again.
8. **A dialog a player opens.** From a player's seat, open the character's
   sheet, click the Equipment tab, and click the stack's Divide control
   (`[data-action="divideStack"]`).
   **Observable:** a `DialogV2` wearing `acks-ui`, 400px wide with
   `options.window.resizable` true, titled "Divide" and the item's name. The
   name is cut off the end, and a long hover shows the whole title.
9. **Popped out.** On the dressed dialog, click the header's controls button
   and then Detach Window. Hover the title in the popup, then call
   `app.attachWindow()` and hover it in the main window.
   **Observable:** `app.element.ownerDocument !== document`. The tooltip
   shows, and `game.tooltip.tooltip.ownerDocument` is the popup's document. It
   sits below the title: the popup's viewport begins at the window's top.
   Attached again, the title answers in the main window.
10. **First rendered in a popup.** Detach the first vehicle's sheet from a
    user-gesture evaluation. Hand its `renderChild`, in turn, a dressed
    dialog, an unclassed one, the second vehicle's sheet, and the system's
    sheets for the second monster and for one character, each constructed as
    the monster's is. In the main window render a dressed dialog and the
    system's sheets for the first monster and the other character.
    **Observable:**
    - Each of the five roots reads `instanceof HTMLElement` false, with
      `ownerDocument` the popup's.
    - The system's two sheets wear `acks-ui`. On each, and on the dressed
      dialog, the dress classes, the computed face of the root and of the
      title, and the `--acks-*` token values equal the main-window copy's.
    - The second vehicle's sheet wears the dress on its root, and its first
      control, `app.element[0]`, wears neither dress class.
    - The character sheet carries the class picker, the roster button and
      influence's button, as its main-window copy does, and a second
      `render()` leaves one of each.
    - A hover in the popup shows the whole title on the four ACKS surfaces and
      nothing on the unclassed dialog.
    - With the popup widened, a real press on the roster button
      (`.acks-henchmen-roster-button`) opens the roster, in the main window.
    - `attachWindow()` on the first vehicle's sheet brings its children back
      with it. The character sheet is then in the main document, still reads
      `instanceof HTMLElement` false, keeps the dress and one of each control
      across a `render()`, and its title answers a hover in the main page.
    - The console holds no error.
11. **A setting changed while a window is popped out.** Detach a vehicle's
    sheet and take a reading at the defaults. Then take one after each of
    these: `fontScale` 18; `theme` `light`, then `dark`, then `follow`;
    `theme` `dark` with `look` `core`; `look` `book`; `fontScale` 14; `theme`
    `follow` with `look` `world`. From `dark` on, take another once core's
    interface pass has run. A reading is each page's pins, a dressed dialog
    rendered fresh in the main window, one handed to the sheet's
    `renderChild`, and the detached sheet itself. The figures are with core's
    colour scheme dark, as the driver's browser has it.
    **Observable:**
    - At every reading the popup's pins equal the main page's, and the two
      fresh dialogs agree in title size, ground, ink and `--acks-paper`.
    - At 18 both pages carry an inline `--acks-fs-base` of `18px` and both
      fresh titles read 19.98px. Under `light` both grounds are
      `rgb(253, 251, 249)`, and under `dark` `rgb(27, 20, 22)`.
    - Under `core` both pages carry `data-acks-look="core"`, neither carries
      `data-acks-theme` or the body class, and both fresh dialogs come up
      undressed, a 13px title on `rgba(11, 10, 19, 0.9)`.
    - A release arrives with no interface pass. After `follow` neither page
      has `data-acks-theme`. After `book` neither has `data-acks-look`, both
      bodies carry the class and both carry `data-acks-theme="dark"` again.
      After 14 neither has an inline `--acks-fs-base`.
    - The detached sheet, open since before each change, follows at once. Its
      title reads 19.98px at 18 and 15.54px at 14, it loses the dress under
      `core`, and after `book` its ground is `rgb(27, 20, 22)` with
      `--acks-paper` at `#1b1416`. A sheet dressed in a page that kept
      `data-acks-look` reads `rgba(0, 0, 0, 0)` and `transparent` there.
12. **A page that opens, and a window that has closed.**
    - With `fontScale` 16.5 and `theme` `light` set, detach a second sheet.
      **Observable:** the new page equals the main one as it opens, a fresh
      title of 18.315px on `rgb(253, 251, 249)` in all three pages, and the
      next change reaches both popups.
    - Set `theme` `dark` and `fontScale` 14, arm the wrap of the drive notes
      with `theme` `follow` and `fontScale` 18, and detach a third sheet.
      **Observable:** the wrap finds the page unlisted, carrying
      `data-acks-theme="dark"` and no inline knob. Once the detach completes,
      the page carries no theme pin and `18px`, as the main page does, and a
      fresh title there reads 19.98px.
    - Call `attachWindow()` on the second sheet and change `fontScale` at
      once, again 400ms later, and then run core's interface pass. Close the
      third popup with its window's `close()` and do the same with `theme`.
      **Observable:** each window reads `closed` and is still listed. No
      change throws, core's pass does not, and the console holds no error.
      Through both changes the closed document keeps the knob and the theme
      attribute it closed with. Core's pass then sets `data-acks-theme` on
      the popup closed by hand, and that write is core's.
13. **Through Configure Settings.** With a sheet detached and the defaults in
    force, open the settings window in the main page and click the module's
    tab. Set the theme to light and the type size to 18 with the keys of the
    drive notes, and click Save. Open it again, set the look to core, and
    save. Open it again, put all three back, and save.
    **Observable:** before each Save, neither page has changed. After each,
    the settings window has closed and the two pages carry the same pins, by
    the figures of step 11: 19.98px on `rgb(253, 251, 249)`, then undressed,
    then 15.54px on `rgb(27, 20, 22)` with no pin left in either page.
14. **Core's own mark outlasts core's pass.** Detach a vehicle's sheet and
    take a reading: whether each detached `<body>` and the main one carry
    `detached`, the detached body's computed `background-color`, and the
    sheet's computed `max-height` and its box. Take one again after each of
    these: core's interface pass; one `ArrowRight` on the fade speed in
    core's Configure Interface, then its header close; the same key press
    saved, then `core.uiConfig` set back; the browser's colour scheme flipped,
    then released, then core's pass with the stored configuration. Detach a
    second sheet and run the pass, and a dressed dialog and run it again. Make
    the first page 1000px tall, run the pass, and take the reading of the
    drive notes with the mark off. Close the second popup with its window's
    `close()` and run the pass at once and 400ms later. Put the first sheet
    back with `attachWindow()` and run the pass once more.
    **Observable:**
    - At every reading each detached `<body>` carries `detached` and reads
      `rgb(46, 44, 41)`, and the main `<body>` never carries it.
    - Read in the evaluation that runs the pass, the mark is off. Read after
      it, the mark is back.
    - A sheet reads `max-height: none` and stands the full height of its
      page: 511px in the page the driver's browser opens, and 1000px in the
      one made that tall.
    - With the mark taken off that tall page, in the same evaluation: the
      ground reads `rgb(0, 0, 0)`, and the sheet reads `max-height: 922px` and
      stands 922px high over 78px of ground. The next reading has the mark,
      and 1000px again.
    - The dialog keeps the inline `max-height` and `max-width` core wrote on
      it as it detached, and its page reads `rgb(46, 44, 41)` after the pass.
    - After the key press the main `<body>`'s `--ui-fade-duration` reads 50ms
      above the stored speed, and the stored speed changes only at Save.
    - With the closed window still listed, neither pass throws, and the
      console holds no error.

**Not reached.** A browser other than the Chromium build the capture driver
launches. The world's UI preset changed from another seat while a window is
detached: it arrives through the `look` setting's own applier and was read,
not driven. In a detached page: a window that carries `faded-ui`, as core's
placeable palettes do, and one minimizing or maximizing. Core has a `detached`
rule for each, and the walk met neither. A change of the operating system's
own colour scheme: the walk stands the browser's media emulation in for it.
In a popup: a scene, region, wall or roll-table configuration
window, the token HUD, a chat card and a directory context menu, whose hooks
take their element through the same resolver. The hit-point window is "The
hit-point tool", step 10; the repair window's own checkbox guard needs a
finding to tick and was read, not driven.

**Teardown.** Close the windows, the constructed system sheet included, set
`look` and `sheetStyle` back to what step 7 found, `theme` and `fontScale`
back to what step 11 found and `core.uiConfig` back to what step 14 found,
and `api.sweepTracked()`.

## Conditions on the palette and on a roll

Covers `conditions.mjs`, `status-effects.mjs`, the palette's arrangement
(`status-palette.mjs`) and its editor (`apps/status-palette-app.mjs`), the
attack throw's condition rows and the damage factor and waived throw it is
told of (`patches/attack-throw.mjs`), the surprise shim (`patches/surprise-card.mjs`),
and the importer's `conditions` document.
The morale page's condition rows are influence's own recipe.
`tools/live/lib-defend-shield.mjs` walks step 21 on the GM seat alone
(`node tools/live/run.mjs lib-defend-shield`); steps 1 to 20 are driven by hand.

**Drive notes:**
- **Price the conditions in your own client, not in the world.**
  `acksExtras.lib.tables.registerTable({id: "conditions", source: "invented",
  tables: {modifiers: {…}}}, {priority: PRIORITY.OVERRIDE + 1, source:
  "live-test"})` registers invented figures for this client alone and outranks
  whatever the world imported. `unregisterTable("conditions", {priority:
  PRIORITY.OVERRIDE + 1})` ends it. Name the priority: a call without one
  drops every layer of the document in that client, the world's import
  included, until the page reloads. A second seat registers its own.
- **A monster's token is unlinked.** Toggle and read its conditions on
  `tokenDoc.actor`. The world actor's statuses do not change when the tracker
  lifts a condition from the token, which reads as the lift having failed.
- **Read an attack's terms from the hook, not the card.**
  `Hooks.on("acksLibPostAttackRoll", (actor, ctx, res) => …)` hands over
  `ctx.terms`, `ctx.damageTerms`, `ctx.damageFactor` and `ctx.autoHit` as the
  roll used them.
- **Roll without a dialog.** An attack takes `{skipDialog: true}`. A save, an
  adventuring throw and a morale roll take
  `{event: {[game.settings.get("acks", "skip-dialog-key")]: true}}`, and the
  Roll they resolve to carries the target it used at `roll.data.roll.target`.
- **Record notifications and rejected promises yourself.** Wrap
  `ui.notifications.info/warn/error` to collect what the roller is told. A
  throw inside a clicked action is an unhandled rejection and never reaches
  `console.error`: listen for `unhandledrejection`.
- **View the scene before creating tokens on it.** Tokens created first raise
  `RenderFlags` errors from the token sense sync while the canvas draws, which
  read as a fault in the code under test.
- **The Surprise Matrix's cells** are
  `[data-action='rollSurprise'][data-adventurer-status][data-monster-status]`;
  `fore`/`fore` rolls both sides. Core's own action, taken from
  `app.constructor.DEFAULT_OPTIONS.actions.rollSurprise`, is the baseline with
  no module wrapper. In the capture driver's browser the combat's round stays
  0 after the roll with or without the wrapper, so do not use it as the
  observable.
- **The token HUD** binds with `canvas.hud.token.bind(token)` after
  `token.control()`; its palette is `[data-status-id]`.
- **A token's `detectionModes` is a map** of id to range, not a list.
  `token.object.vision` exists only while the token is controlled, so
  `token.object.control()` comes before any `_canDetect` or
  `canvas.visibility.testVisibility(point, {object})` reading.
- **A creature that hears.** A monster whose stat block records
  `vision: ["blind"]` and nothing else reads as having shadowy senses; a sense
  listed under `otherSenses` with an unknown type gives it none, and a check on
  it then passes for the wrong reason.
- **Read an attack's rows from the system's own outcome.** Arm
  `Hooks.on("acksLibPostAttackRoll", (actor, ctx, outcome) => …)` and roll
  with `actor.makeAttackThrow({item, attackType: "melee", skipDialog: true})`:
  `outcome.attackRoll` is the throw rolled, its terms the rows the card
  names, and `outcome.damageRoll` the damage; `ctx.conditions[attackType]`
  is the condition math the contributor read for that kind.
- **Fire the import into a global** and poll it
  (`TEST_ENVIRONMENT.md`, chained waits):
  `cookbookImportTables(["conditions"])` reads one document in seconds.
- **Roll a save under the system's own key.** Read the keys from
  `CONFIG.Actor.dataModels.character.schema.fields.saves.fields` (`blast`,
  `implements` since acks 14.1.0). A roll under a key the actor does not have
  proves nothing about the throw it was meant to be.
- **Start a fixture combat with `combat.update({round: 1, turn: 0})`.** The
  system's `startCombat` opens the Surprise Matrix and leaves the round at 0,
  and a `nextTurn` from round 0 begins round 1 on nobody's turn. Print
  `combat.combatant?.name` beside every reading; a helper that names "the
  other one" for a null combatant reports a turn that never began.
- **The system posts a chat line at every new round**, and no fixture speaks
  it. Wrap `CONFIG.ChatMessage.documentClass.create` in the walk's own client
  to collect the uuid of everything that client asks Foundry to post, and
  `api.track` those with the fixtures' own messages.
- **A missile weapon with no ammunition** tells "Out of ammunition" and still
  rolls; the hook still hands over the terms.
- **A real mouse drag through DevTools** (`Input.dispatchMouseEvent` on a
  second socket to the driver's page): pressed on the source, a dozen moves,
  **two more moves over the drop point**, released. A move that changes the
  element under the pointer fires `dragenter` only; the `dragover` that
  accepts the drop needs a second move over the same element, and without it
  no `drop` is ever sent. Read both ends' boxes after the last scroll, never
  with a `scrollIntoView` between them. `Page.bringToFront` first.
- **Keys and typed text.** With a tile focused, `Input.dispatchKeyEvent`
  `rawKeyDown` then `keyUp` with `key`, `code` and `windowsVirtualKeyCode`;
  text goes into the focused box with `Input.insertText`.
- **The editor's dialogs** carry the class `acks-extras-palette-dialog`: find
  the newest such application in `foundry.applications.instances`. Click the
  control that opens one without awaiting the action, which resolves only
  when the dialog is answered.
- **The stored arrangement is a `Setting` document, and this run's fixture.**
  `game.settings.storage.get("world").getSetting("acks-extras.statusPalette")`
  is null until the first Save. Stop if it is not null before the walk: that
  arrangement is someone's. `api.track` its uuid after the first Save. Reset
  and Save before the sweep: deleting the document calls no change handler,
  so a client still open keeps the arrangement it last heard.
- **A reloaded page opens on the world's active scene, or on none.** Wait for
  `game.ready`, read `CONFIG.statusEffects`, then view the fixture scene again
  before binding a token HUD.
- **An effect is dragged from the module's character sheet.** One with a
  duration is a row under Timers, one without a row under Modifiers in force;
  press on the row's name, clear of its controls. The system's own sheets
  drag no effect row.
- **Two clients on one GM seat both lift.** "ActiveEffect … does not exist"
  at a turn change, once per lifted state, is a second client of the same
  user lifting beside this one. Rerun alone before reading it as a fault.
- **Create the fixture combat `active: true`.** `game.combat` is the tracker's
  viewed combat only while the tracker is rendered; during a re-render it
  falls back to the first active combat. An inactive fixture then reads as no
  fight between two status toggles, and the second effect's `start` is all
  null.
- **Find a created token by its actor.** `createEmbeddedDocuments("Token", …)`
  hands the documents back in no promised order, and a walk that indexes them
  runs every step on the wrong creature without one error.
- **The system clears initiative at each new round** (`game.settings.get(
  "acks", "initiativePersistence")`, `reset` by default: read it, never set
  it) and lists the unrolled with the hostile first. `combat.rollAll()`
  refuses unless the system's own start ran; `combat.rollInitiative(ids)` is
  the method its buttons reach, and it puts the tracker on the first
  combatant 200 ms after its update lands. A direct
  `updateEmbeddedDocuments("Combatant", [{_id, initiative}])` leaves the
  tracker on whoever was current, at that one's new place.
- **Rig the die through `CONFIG.Dice.randomUniform`**, restored in a
  `finally`: `() => 0.025` throws a 20 on core 14 and `() => 0.975` a 1. Roll
  once and read `roll.terms[0].total` before trusting either.
- **A token dragged through DevTools.** Collapse the sidebar,
  `canvas.animatePan({x, y, scale: 1, duration: 0})` to the token, read both
  ends with `canvas.clientCoordinatesFromCanvas`, then: pressed, twenty moves
  90 ms apart each carrying `buttons: 1`, released. Eight quick moves select
  the token and move nothing. An arrow key sent to the same page moves
  nothing in the driver's browser.
- **The tracker's own control** is
  `ui.combat.element.querySelector('[data-action="nextTurn"]')`, clickable by
  the pointer once `ui.sidebar.changeTab("combat", "primary")` has shown it.
- **A player's client sees a fight only on the scene it views.** Call
  `scene.view()` from that seat before reading what a move there costs.
- **A weapon offers the attack kinds its flags name.** `melee`, `missile` and
  `special.thrown` together offer all three; core's `normalizeChoices` rolls
  the weapon's first kind when `attackType` is one it does not offer, so a
  melee-only weapon asked for a missile attack reads as a melee one. Check
  `ctx.conditions[kind].kind === kind` before reading a term.
- **A shield is read off the items.** `shieldOf` is true for an equipped armour
  item of type `shield`, whatever its Armor Class, and an unequipped shield on a
  monster reads null like none at all. A kept shield item on an unlinked
  token's actor is found by marker in `tokenDoc.actor.items` and built there,
  and brought to its equipped state at the start of every step.
- **A monster's shield is equipped from its Follower Card.** A monster's
  default sheet is lib's Follower Card; its gear row's worn toggle is
  `[data-action="fcToggleEquip"][data-item-id]`. The system's own monster
  sheet draws no equip control at all.
- **A given state is proven before it is read.** The effect's `start` names the
  walk's combat, the giver's combatant and a non-null initiative.
- **Take a creature's own Defend on its own turn, in the walk's combat.**
  Foundry stamps a new effect's `start` with the world's current combat,
  whichever it is: a kept fixture's started combat with no scene (such as
  `lib/round-combat`) stamps an effect on a creature that is not in it.
  `giverOf` answers null for a fight the bearer is not in, so the state is
  still the bearer's own, but the stamp then names that other fight and not
  the walk's.
- **A retired status's effect is built as a toggle made it.** A toggle sets
  `showIcon` to always shown; an effect made by hand with conditional
  `showIcon` and no duration draws no icon at all.

**Fixtures (as GM, each id recorded with `api.create` or `api.track`):**
- A scene, created with `active: false`, `ownership.default` OBSERVER, and
  viewed with `scene.view()`.
- "Hero", a `character` with `prototypeToken.actorLink: true`, owned by the
  Player seat, carrying a melee weapon and a missile weapon, with a token on
  the scene.
- "Goblin", a `monster` with `flags["acks-extras"].extras.size` set to the
  character's size, carrying a melee weapon, with a token on the scene.
- The chat messages the rolls post: collect the ids of messages whose content
  or speaker names a fixture, and `api.track` them.
- For steps 14 to 17: a third weapon on Hero that is both melee and missile
  (a thrown one), the saves' stored targets set to one known number, an Active
  Effect on Hero with a change and no duration, another with a duration, and
  the stored arrangement (drive notes).
- For steps 18 to 20: "Guard", a second linked `character` with a token, and
  a combat of the three made `active: true` with an initiative on each.
- For step 21 (kept, found by marker, never swept): the scene `lib/defend-scene`;
  the characters `lib/defend-hero`, `lib/defend-guard` and the attacker
  `lib/defend-raider`, each with a linked token (`lib/defend-hero-token`,
  `lib/defend-guard-token`, `lib/defend-raider-token`); the shield items
  `lib/defend-hero-shield` and `lib/defend-guard-shield` (armour, type `shield`,
  Armor Class left at its blank 0); the attacker's one weapon
  `lib/defend-raider-weapon` (melee, missile and `special.thrown`); the monster
  `lib/defend-goblin` with its unlinked token `lib/defend-goblin-token`; and
  `lib/defend-goblin-shield`, an item that lives on that token's own actor. The
  walk's own products (its combat and the two rows in it, the effect holding the
  retired id, and the cards it posts) are swept by id.

1. **The palette.** Read `CONFIG.statusEffects` and open the Hero token's HUD.
   **Observable:** an entry per catalogue condition plus `dead`, `invisible`
   and Running, every name localized, none of Foundry's generic ids, and
   `CONFIG.specialStatusEffects.BLIND` is `blinded`. Clicking Prone in the HUD
   puts `prone` on the actor; clicking again takes it off.
2. **Nothing imported.** With no figures registered, mark Hero Fatigued and
   attack Goblin twice.
   **Observable:** no term on either throw; one warning that nothing was
   applied for Fatigued, on the first roll only.
3. **The attacker's own conditions.** Register the invented figures. Attack as
   a Countercharging Hero; as a Blinded Hero with the missile weapon; with two
   Countercharging effects and two Fatigued effects, one flagged
   `conditionStacks: 2`; as a Shrunk Hero. The figures the system's own
   effects carry on these throws (Prone, Blinded, Queasy and the rest) are "The
   system's condition effects carry their figures", below.
   **Observable:** a Countercharging term; for the missile, no term and a
   warning that the attack is ruled out; Countercharging once and Fatigued at
   three times its figure, on the throw and on the damage; a damage factor.
4. **The target's conditions.** Attack a Prone Hero as Goblin; a Disordered
   and Flanked Hero; a Prone Goblin as a Countercharging Hero; a Paralyzed
   Goblin in melee; a Hidden Goblin with the missile weapon. Then target the
   Goblin token and call `hero.targetAttack(…)`.
   **Observable:** a "Vulnerable (target)" term; no Disordered term (the
   Hero's Armor Class holds the system's step) and no Flanked term (the flank
   is the system dialog's direction choice); the attacker's and the target's
   terms on one throw; `ctx.autoHit` naming Helpless and the card reading an
   automatic hit; a warning that the attack cannot be made, with no term. The
   targeted roll's card line names the target's term.
5. **The creature's own rolls.** Roll a save as a Fatigued and Blessed Hero, an
   adventuring throw as a Queasy Hero, and morale as a Shaken Goblin token.
   Read a Blinded Hero's `system.movementacks` before, during and after.
   **Observable:** the save's and the throw's target moved by the figure, the
   stored field and `_source` unchanged afterwards, and a notification naming
   the condition; the fear-only row told as not applied; the morale formula
   carrying the figure once; every derived speed scaled while Blinded and back
   afterwards.
6. **Surprise.** Mark Hero Blinded and the Goblin token Deafened, start a
   combat holding both, and click the `fore`/`fore` cell.
   **Observable:** one notification naming both figures; the surprise card's
   totals lower by them than core's own action gives; both actors'
   `system.surprise.avoidsurprise` back at their stored value.
7. **The tracker.** In a started combat, mark both combatants Charging and
   Berserk and Hero Prone. Advance two turns, mark Hero Charging again, and
   delete the combat.
   **Observable:** each combatant loses Charging as its own turn begins and
   keeps it through the other's; deleting the combat takes Berserk from both
   and leaves Prone and the re-applied Charging.
8. **A status from before the palette.** Create an effect on Hero with
   `statuses: ["blind"]`. Scan the repair tool's "Statuses from before the
   conditions list" check and fix this run's finding only, by its uuid.
   **Observable:** the finding reads "blind becomes Blinded.", the effect's
   statuses become `["blinded"]`, and a second scan no longer lists it.
9. **The player seat.** Join as Player from the driver's own browser, register
   the invented figures there, and attack the Prone Goblin with Hero.
   **Observable:** the same terms a GM gets. The seat cannot lift the
   goblin's condition; Foundry refuses the delete.
10. **The import.** Unregister the invented figures and run
    `cookbookImportTables(["conditions"])` with the Revised Rulebook connected.
    **Observable:** the report lists the `conditions` document and no missing
    book or table; `conditionsReady()` is true; every slot in
    `CONDITION_SLOTS` holds a number; an attack between conditioned fixtures
    carries non-zero terms.
11. **A proficiency throw and the save cell.** Give Hero an `ability` item
    with a flat target, register the invented figures, and roll it with
    `acksExtras.abilities.rollAbility(item, null, {skipDialog: true})` clean,
    Queasy, and Queasy with Blinded. Open Hero's sheet and click the ability's
    `[data-action='roll']` button with the skip key held. Then mark Hero
    Fatigued and read the sheet's `[data-roll^='save']` cells.
    **Observable:** the target moves by Queasy's figure and not by Blinded's,
    whose row waits on sight; the button's tooltip and the posted card carry
    the moved target; each save cell shows the signed figure, toned as a
    penalty, and its tooltip names a modifier in force.
12. **The senses.** In a dark scene, control a token whose creature hears
    (drive notes) and read `senseProfile`, the token's detection modes, the
    shadowy mode's `_canDetect` and Hero's visibility: clean, Deafened, clean
    again, and Slumbering. Then control a token with lightless vision and read
    the lightless mode against a Hero who has an ability named for hiding:
    clean, Hidden, clean again.
    **Observable:** Deafened and Slumbering each suppress the profile, take the
    shadowy mode off the token, turn `_canDetect` false and hide Hero, and
    lifting either brings all four back; Slumbering does it with only
    `slumbering` among the creature's statuses. Hidden turns the lightless
    reading false and hides Hero, and lifting it restores both.
13. **The rows on the system's card.** Attack as in steps 3 and 4 with the
    post-attack hook armed (drive notes).
    **Observable:** the system's attack card lists each condition's row under
    its own name, the target's beside the attacker's, and its damage roll
    carries the damage row; `system.attack.mod` and `system.damage.mod` read
    as stored afterwards; a scaled damage roll and a waived throw are each
    told in a notification as something the throw cannot carry; a ruled-out
    attack warns and rolls.
14. **The states of a round on a roll.** With the invented figures: attack a
    Defending Hero as Goblin, and a Defending Goblin with Hero's missile
    weapon; a Defending Goblin holding an equipped shield, with the missile weapon, the
    thrown one and the melee one; a Defending and Casting Goblin; a Goblin in
    Cover, waist-high with the missile weapon and with the melee one, then
    Cover, waist-high and Cover, chest-high; attack as a Countercharging Hero, then attack that Hero,
    and a Retreating one; attack as a Readied, Delayed, Withdrawing and
    Casting Hero. Roll the Blast save and another as a Hero in Cover, waist-high,
    in both covers, Defending with a shield equipped, that and Casting, and in
    Cover, waist-high and Hungry. Open Hero's sheet and read the `[data-roll^='save']` cells.
    **Observable:** a "Defending (target)" term in melee and none for the
    missile, Hero holding no shield; against the Goblin with no shield item,
    melee only and a notice that Defending's missile figure waits on a shield;
    with a shield equipped, Defending's missile
    figure, its thrown figure, and its melee figure; no term for the caster; cover's term on the missile and none
    in melee, and only the greater cover's when both are set; the
    countercharge's own term, and no Disordered term against it or against
    the retreat; no term and no warning for the four that carry no figure. The
    Blast target moves by cover's figure, by the greater alone, by
    Defending's with a shield equipped, and not at all for the caster; the other save's target does not
    move, Hungry's step being on the system's roll; the stored target and
    `_source` read the same afterwards. The
    sheet's Blast cell shows cover's figure where the other four show none.
15. **The tracker and the round's states.** In a started combat (drive notes),
    on Hero's own turn mark Hero with every state of step 14, and on the
    Goblin's own turn mark its token Defending, Readied, Cover, waist-high and Delayed.
    Advance over the round's end, roll the new round (`combat.rollInitiative`),
    and advance to each turn.
    **Observable:** as the round opens, before its roll, Delayed comes off
    both (the system's doing) and nothing else comes off anyone. In the rolled
    round each one's turn takes its Readied, Casting, Defending,
    Countercharging, Retreating and Withdrawing, and cover is still on both.
    No error is logged.
16. **The palette editor.** Assert nothing is stored. Open **Arrange the
    palette** from this module's settings and call
    `acksExtras.lib.statusPalette.open()`. Drag a tile before another, a tile
    onto *Off the palette* and back to a place, with the mouse. Focus a tile
    and press Right, Left, Home, End, Delete, Enter. Type in the filter. Press
    *Add all* on each group. Make a status with **New status** (a typed name,
    a picked icon, no id); ask again with an id Foundry's generic list used,
    one a condition has, a misshapen one, and no name, then Cancel; rename the
    new status. Drag each effect from Hero's sheet onto a tile, the one with a
    duration from its Timers row. Drop an Actor's drag data. Save.
    Bind Hero's token HUD on the GM seat and on a Player seat that has not
    reloaded. Toggle each new status on Hero, from both seats. Reload the GM
    page. Take a condition off and Save. Move a tile and close: answer No,
    then Yes. Shrink the window to a phone's width. Delete both statuses,
    Reset, Save.
    **Observable:** one window however it is opened, listing the catalogue and
    the states by name with Save disabled, and the tracker's two other
    marks and Foundry's own statuses in groups under *Off the palette*. Every
    id the system ships (`CONFIG.ACKS.conditions` and `combatStates`) shows
    the system's localized `name` and its `img`, on its tile and on the HUD,
    under Conditions, or under Combat tracker for Readied and Delayed, which are
    on the palette by default; the module's own marks (Casting, Countercharging,
    the two Cover grades, Defending, Retreating,
    Withdrawing, Diseased, Frostbitten, Dead, Invisible, Running) are under
    States with the module's names, and Immune, Resistant and Subjacent stay
    under Conditions with the module's. No tile carries `covered`,
    `coveredGreater`, `concentratingStationary` or `defendingShield`, and `vomiting` and
    `concentrating-and-stationary` are there once. Each
    drag and each key moves the one tile, the focus stays on it, and Save
    comes alive. The filter leaves the matching tiles and keeps the caret.
    *Add all* empties its group onto the end of the palette. The new status is
    last on the palette with its icon and its Edit and Delete controls; each
    refused id is said and asked again with what was typed; Cancel adds
    nothing; the rename keeps the id. Each effect becomes a tile at the place
    it was dropped, marked as carrying an effect, and the Actor is refused
    with a notice. After Save the setting holds the tiles' order, every
    `CONFIG.statusEffects` entry has its place as `order`, and both seats' HUD
    lists the statuses in that order. A toggled status of the Judge's own
    makes an effect with its name and icon, and the adopted ones carry the
    dropped effect's `system.changes` and duration. The reloaded page builds
    the same list before any scene is viewed. The condition taken off has
    `hud: false`, is absent from the HUD, and is still set by
    `toggleStatusEffect`. No keeps the window and its draft; Yes closes it and
    stores nothing. The small window shows one column, scrolls, cuts no tile,
    and keeps both footer buttons inside the frame. After Reset and Save the
    setting holds no order, the list is the catalogue's again on both seats.
17. **The Player seat and the palette.** From the Player seat, open the
    module's settings, call `acksExtras.lib.statusPalette.open()`, and try
    `game.settings.set("acks-extras", "statusPalette", …)`.
    **Observable:** no *Arrange the palette* entry; the call returns null with
    a warning that only a GM arranges the palette; Foundry refuses the write.
18. **A defence given to an ally.** Give Guard an equipped shield. In a rolled
    round of the three, on Guard's turn mark Hero Defending and Readied. Read
    each effect's `start`, `subjectOf(hero).gifts`, and the melee terms and the
    Blast figure against Hero (`attackMath`, `rollMath`). Mark Hero Casting,
    then Guard Casting, then lift Guard's. Press the tracker's Next Combatant to
    Hero's turn, on through the round, and to Guard's next turn.
    **Observable:** both effects' `start.combatant` is Guard's combatant;
    `gifts` holds `defending`, whose `shield` is true, and not `readied`. The
    defence's term and its Blast figure stand while Hero casts, go while Guard
    casts, and come back. Hero's turn takes its Readied and Casting and leaves
    the defence; Guard's next turn takes it.
19. **A round opens before it is rolled.** On each round's last turn mark all
    three Readied, then advance. One round each: roll everyone at once; roll
    one combatant at a time; roll two of the three and press Next Combatant;
    roll nobody and press it. In the last two, mark the round's first
    combatant Defending before pressing. In one opened round, move a Readied
    token before anything is rolled.
    **Observable:** as each round opens the tracker stands on a combatant with
    no initiative, nobody loses anything, and the move costs nothing. Rolled
    at once, only whoever comes out first loses Readied, and the others at
    their turns. Rolled one at a time, the tracker goes to each first-so-far
    and nobody loses anything until the last roll, then only the first. With
    one unrolled, or none, pressing Next takes Readied from the combatant the
    tracker left and leaves the Defending it took up that round, and takes
    Readied from the one it lands on.
20. **Lost before it ends.** Mark Hero Readied, Casting and Cover, waist-high and the
    Goblin token Readied and Cover, waist-high. Heal Hero, then `hero.applyDamage(3,
    1)`; damage the Goblin token's actor. Mark again and roll a save with the
    die rigged to 20, then to 1. Mark again and, with Guard acting, drag
    Hero's token and update the Goblin's position; on Hero's own turn move
    Hero's. From the Player seat lower Hero's hit points, then move Hero's
    token while Guard acts.
    **Observable:** healing costs nothing. Damage takes Readied and Casting
    from Hero and Readied from the token's own actor, whose world actor keeps
    its hit points, leaves cover, and tells the client that dealt it who is no
    longer what, and why. The made save costs nothing; the failed one costs
    both and says so. A token moved while Guard acts loses Readied and keeps
    Casting, by a drag (`movement.method` is `dragging`) and by an update;
    moved on its own turn it keeps both. The Player's client lifts and is told
    for the changes it makes, and the GM's client says nothing for them.

21. **A Defend reads the shield at the roll.** With the invented figures
    registered, mark Hero and the Goblin token Defending; Hero holds a shield
    item (armour, shield type) with its Armor Class left blank, equipped, and
    the Goblin token (a monster) holds none. Attack each with the missile, thrown and melee
    weapons and roll each one's Blast save; read `subjectOf(actor).shield`.
    Unequip Hero's shield and repeat; equip it again. With the Goblin token still
    holding none, attack it with the missile weapon and roll its Blast save, then equip a
    shield item on the token's own sheet and repeat. In a rolled round, on Guard's turn mark Hero Defending with Guard
    holding the shield and Hero not, then with Hero holding it and Guard not.
    Last, make an effect on Hero through the API whose `statuses` holds the
    retired `defendingShield` id, then attack Hero and roll its Blast save.
    **Observable:** Hero's `shield` is true while equipped and false when
    carried, blank Armor Class or not; equipped, Hero's terms carry Defending's
    missile, thrown and melee figures and its Blast target moves by the Blast
    figure; unequipped, melee only, with no notice and nothing named unpriced.
    The Goblin token has `shield` null: melee only, and each missile attack
    and Blast save raises an info notice that names Defending and "where an
    equipped shield is held" and applies nothing; equipped on its own sheet,
    the rows apply and the notice stops. Given, the rows follow Guard's shield
    in both directions (`gifts.defending.shield` is Guard's). The retired id
    contributes no term and logs no error, and its icon stays on Hero until it
    is removed by hand.

**Teardown.** `unregisterTable("conditions", {priority: PRIORITY.OVERRIDE +
1})` in every seat that registered, then `api.sweepTracked()`. The scene takes its tokens with it and
a deleted combat sweeps as missing. The imported `conditions` document is
world ruledata and stays, like every other imported table. The stored
arrangement is swept with the rest, after step 16's Reset and Save.

## The system's condition effects carry their figures

Covers the palette's registration of the system's entries and of a state
that brings a condition (`status-effects.mjs` `knownStatuses`,
`conditionEffectId`), the step reader (`roll-mods.mjs` `conditionSteps`),
the rule that one condition's change applies once (`roll-mods.mjs`
`countsOnce`, on Foundry's `shouldApplyChange`), the monster terms on an
attack and the monster step on a save (`status-effects.mjs`), the Armor Class
waiver's decision (`conditions.mjs` `acWaivedSet`), and the attack card's
line for a character target (`attack-card-target-ac.mjs`), the lines the
character sheet's Armor Class and save modifier tooltips draw (`roll-mods.mjs`
`effectLines`, `stepLabel`) and the notice a monster's save step is told by.
`tools/live/lib-conditions.mjs` walks steps 1–13. The module's own rows (morale, surprise, speed, the states of a
round) are "Conditions on the palette and on a roll", above.

**Drive notes:**
- **Read every expected step from the system's entry, in the page.**
  `CONFIG.ACKS.conditions.find(c => c.id === id).system.changes` is what a
  toggle copies into the effect. Compare a reading with it there and carry
  back whether they matched: no figure is typed into a walk, and none is
  printed by one. An entry of `CONFIG.statusEffects` that names `statuses`
  is expected to carry the system's changes for its own id followed by those
  of each id it names.
- **A step belongs to the condition whose system entry carries its key.** On
  an effect that holds a state and the condition it brings, the reader and an
  attack's terms name the brought condition, so filter by the effect's whole
  status list, not by the id that was toggled.
- **"Once" is read at every neighbour and in both orders.** With the state
  on, set the brought condition by hand, lift the state, set it again (it is
  now the later effect), lift the hand-set one. The field, the reader and the
  rolls must show each condition's step once at each of those stages.
- **The HUD's tiles** are `canvas.tokens.hud.bind(token)` then
  `hud._prepareContext({})`: `statusEffects` holds a tile per id with
  `isActive`. Close the HUD afterwards.
- **A first preparation needs a load.** Every later update prepares an actor
  again, so a field read after the walk's own writes proves nothing about the
  load. Hold the doubled condition from the GM seat, reload the Player seat
  through its debugger target, and read the field there before anything else
  runs.
- **Hold the die** (`CONFIG.Dice.randomUniform = () => 0.5`, restored at the
  end) and difference two rolls. For a throw,
  `(total₁ − total₀) − (targetValue₁ − targetValue₀)` is what the condition
  did to it, whichever side the figure landed on; for a save, the same with
  `roll.data.roll.target`. A figure counted twice or not at all shows as that
  difference missing the step.
- **A character's step is in a field, a monster's is a term.** The system
  folds `system.ac.mod` into a character's `ac.value` and adds
  `system.save.mod` to a character's save; it does neither for a monster, so
  the same check passes for opposite reasons on the two. Read which side
  moved as well as the difference.
- **An attack's condition math** is `ctx.conditions[attackType]` on
  `acksLibPostAttackRoll`: `terms` (`{condition, value, side}`) and `waived`.
  The system's own lines are `outcome.result.attack.modifiers`, labelled with
  the effect's name.
- **Draw a card for a seat with `message.renderHTML()`** in that seat's page:
  the system removes what the seat may not see after the module's hook has
  run, so the element handed back is what that seat is shown.
- **`acks.showTargetACToPlayers` is the world's.** Read it, never set it: the
  Player seat's reading of the card is whichever the world shows, and the
  other is a gap to name.
- **Target with `canvas.tokens.setTargets([id], {mode: "replace"})`** on the
  viewed fixture scene, and clear it afterwards.

**Fixtures (kept, found by marker):**
- `lib/core-cond-pc`, a `character`, with a melee weapon
  `lib/core-cond-pc-weapon`.
- `lib/core-cond-monster`, a `monster`, with a melee weapon
  `lib/core-cond-monster-weapon`.
- `lib/core-cond-waiver-monster`, a `monster`, with a melee weapon
  `lib/core-cond-waiver-weapon` and an `ability` `lib/conditions-waiver`
  whose `flags["acks-extras"].extras.effects` holds one row `{type:
  "modifier", target: "acWaiver", conditions: ["disordered"]}`. Step 4 writes
  that row again before it reads.
- `lib/core-cond-waiver-pc`, a `character`, with an `ability`
  `lib/conditions-waiver-pc` holding the same row. The walk writes that row
  again before it reads.
- `lib/core-cond-scene`, a scene, and on it `lib/core-cond-pc-token` and
  `lib/core-cond-waiver-pc-token` (linked), `lib/core-cond-monster-token`
  and `lib/core-cond-waiver-token` (unlinked).
- Every step starts with none of the system's change-carrying conditions and
  none of the states that bring one on the four tokens' actors: an effect
  naming one is deleted first.
- The run's own products are the cards its rolls post and step 5's effect;
  they are tracked by id and swept.

1. **The palette.** Read `CONFIG.ACKS.conditions` and `CONFIG.statusEffects`.
   **Observable:** for every id whose system entry carries `system.changes`,
   the registered entry carries them under the system's name and icon; no entry
   carries a change the system does not ship for it or for a condition it
   brings; Readied and Delayed are on the palette. Charging, Countercharging
   and Retreating name Disordered in `statuses`, Starving and Underfed name
   Hungry, and no other entry names a status; each of the five has an `_id`
   of sixteen letters and digits, all different. No two entries the Token
   HUD shows share an `img`.
2. **Each condition on a character.** For each such id: read the fields its
   changes name and `ac.value`, roll a save, attack the monster token and have
   it attack back; toggle the condition on the character and do the same;
   toggle it off.
   **Observable:** one effect carrying the system's changes; each named field
   moved by its change, once; `conditionSteps` answers the Armor Class and
   save steps from the effect; the character's throw names the effect once,
   carries no module term for it, and moves by its step; `ac.value` holds the
   Armor Class step and a throw against the character carries no term for it;
   the save step is on the system's roll and the number to reach does not
   move; every field is back afterwards.
3. **Each condition on an unlinked monster token.** The same, on the token's
   actor, against the character token.
   **Observable:** as step 2 for the effect, the fields, the reader and the
   monster's own throw. `ac.value` does not move, and a throw against the
   monster carries one term for the condition, the step reversed. The save
   step lowers the number to reach and the system's roll does not move.
4. **A waived Armor Class figure.** Mark the waiver monster's token Disordered
   and attack it; mark it with a second condition that has an Armor Class
   change and attack again.
   **Observable:** the reader answers Disordered's step under `waived`; the
   throw carries no term for it, lists it in `waived`, and does not move; the
   second condition keeps its term.
5. **An effect that carries no change.** Create an effect on the character
   with `statuses: [id]` and nothing else, as one made before the palette
   carried the system's changes.
   **Observable:** the character has the condition, no field moves, and the
   reader answers no step.
6. **The card's line.** Mark the character with a condition that has an Armor
   Class change and attack it as the monster; attack the marked monster as
   the character; attack the clean character. Draw each card on the GM seat
   and the first on the Player seat.
   **Observable:** the stored content of each card is the system's alone. The
   GM seat reads one line in the first card's footer naming the effect with
   its step, a tooltip naming it, and no `title`; a second draw holds the
   same one line. The monster's card and the clean character's hold no line.
   The Player seat reads the line with its step where the world shows target
   Armor Class to players, and the name alone, with no step on the line or in
   its tooltip, where it does not.

7. **A state that brings a condition, on a character.** For each of the five:
   toggle it on the character; read the effect, the token's icons and the
   HUD's tiles; then walk the stages of "once" above beside the brought
   condition set by hand, and, for the first state of each brought condition,
   beside a second state that brings it. At each stage read the fields and
   the reader, attack the bearer where an Armor Class step stands, roll a
   save where a save step stands, and make the bearer's own throw where an
   attack step stands. Last, create an effect holding the state alone (the
   shape of one made before the entry had its id), set the brought condition
   by hand, and call lib's `lift(actor, [state])`, the tracker's own call.
   **Observable:** one effect under the entry's `_id`, holding the state and
   the brought condition, carrying the state's changes followed by the
   brought condition's; one icon added; the state's tile lit and the brought
   condition's not; at every stage each field moved by each condition's
   change once, the reader answers one step per condition, and the throw
   against the bearer, the save and the bearer's own throw count the step
   once; `lift` ends the state's effect and the one holding it alone and
   leaves the hand-set copy; everything is back afterwards.
8. **The same on an unlinked monster token.**
   **Observable:** as step 7, the Armor Class step arriving as one term.
9. **A waived character.** Toggle a state that brings Disordered on the
   waiver character and attack it as the monster.
   **Observable:** `ac.value` moves by the step, since the system applies it;
   the reader answers the step under `waived` and the throw carries no term;
   the card's line names the effect once all the same.
10. **A seat that loads with a condition carried twice.** On the character,
    toggle a state that brings Disordered and then Disordered itself; reload
    the Player seat; read the character's `system.ac.mod` and `ac.value`
    there; lift both from the GM seat.
    **Observable:** two effects carry the condition and the GM seat's field
    moved by the step once; the Player seat holds the same field and the same
    Armor Class from its first preparation, with no error from load through
    ready; the field is back afterwards.
11. **The sheet's tooltips name each effect.** Character sheet → Stats tab →
    the Armor Class rows' figures and the note beside the saving throw
    modifier's label, each read from its `data-tooltip-text`. Render the
    sheet on Stats with no condition; with one condition whose entry changes
    `system.ac.mod`; with one whose entry changes `system.save.mod` (hover
    this note); with a state that brings an Armor Class condition; with that
    condition set by hand after the state; with the hand's copy alone; with
    the state set after the hand's copy; and with none again. The expected
    line is built in the page from the effect's name, the condition's name
    and the system's change through the lang strings, never through
    `effectLines`.
    **Observable:** each effect that moves the figure is on one line with its
    step, a state's line naming the condition it brings in brackets; where
    two effects carry one condition, only the effect whose change the system
    applied has a line; the system's "Other Effects" line shows at no stage,
    so the lines and the stored value make the whole figure; the hover shows
    core's tooltip with the attribute's text and the note has no `title`.
12. **A monster's saving throw names the effect.** With core's notices
    recorded, roll a monster's save, set a condition whose entry changes
    `system.save.mod`, roll again, lift it; then the same on the character.
    **Observable:** the monster's second roll tells one notice naming the
    effect and its first tells none; the character's tells none, since the
    system's own roll carries the step.
13. **An effect that sets or bounds a figure says its change's type.** On
    the character make three effects of the walk's own, by
    `createEmbeddedDocuments`: one that adds to `system.ac.mod`, one that
    overrides it and one that upgrades `system.save.mod`, each figure set
    from the field's value at that moment; open the Stats tab and read the
    tooltips, hover the Armor Class figure, then delete the three by id. On
    the monster make one effect that carries the status of a condition with
    a save change and overrides `system.save.mod`, roll a save with core's
    notices recorded, and delete it by id; then one that carries the status
    of a condition with an Armor Class change and overrides `system.ac.mod`,
    attack the monster from the character, and delete it by id. The expected
    lines are built from
    the effect's name and Foundry's `EFFECT.CHANGES.TYPES` word through the
    lang strings.
    **Observable:** the overriding and the upgrading effect each have one
    line with the word after the name; the adding effect's line has none;
    neither typed line shows bare; "Other Effects" does not show; the hover
    shows core's tooltip with the attribute's text and no `title`; the
    monster's save tells one notice naming the effect, its condition in
    brackets, then the word; the attack's throw lists one modifier naming
    the target's condition, then the word, and none naming it bare.

**Not walked by the script:** missile and thrown attacks; a damage roll's
own lines; a spell carrier's card; the line in a detached chat window; an
effect of one of the five states made before the palette named what it
brings (its tile stays unlit and a click makes a second effect); a world
with libWrapper where the walk's does not have it, or the reverse (the
walk's census notes which); a tooltip line for an effect that multiplies or
downgrades the field; the change's type on the attack card's line and on a
saving throw's parts; the remainder line where an effect the lines cannot
read moves the figure; a monster's save that carries a condition part of the
module's own beside the system's step.

**Teardown.** Restore the die and remove the walk's hooks in each seat, clear
the target, and sweep the tracked cards and step 5's effect. Step 13 deletes
its own effects by id before it returns. The fixtures stay. Step 10's reload leaves the Player seat without the walk's hooks, so
nothing is restored there.

## The Surprise Matrix with a combatant that cannot roll

Covers `leaveOutUnrollable` and the caught throw in
`patches/surprise-card.mjs`. One GM seat; the conditions recipe's drive notes
on the matrix's cells, notifications and rejections apply.

**Fixtures, kept and found again by marker (`flags.world.fixture`), built
carrying it where none stands:** `lib/surprise-pc-a` and `lib/surprise-pc-b`
(`character`), `lib/surprise-monster` (a `monster`), `lib/surprise-cart` (an
actor of a type with no `system.surprise`; an `acks-extras.vehicle` is the
simplest, since it has no automation of its own), and the scene
`lib/surprise-scene` with a linked token for each: the characters and the cart
friendly, the monster hostile. Each step starts a combat of its own, so the
combats are a create path: `lib/surprise-combat-all` holds all four,
`lib/surprise-combat-cart` holds the cart and the monster, and a walk deletes
its last run's before it builds them again. So are the surprise card and its
combatants' `surprised` statuses: a walk retires its last run's card,
`lib/surprise-card`, and starts step 1 by clearing the statuses from the four
actors.

**Drive mechanics.** `combat.startCombat()` opens the matrix; on a page with
the pane hidden, poll `foundry.applications.instances` for the instance whose
`options.combat` is that combat before clicking. A second call before the
first renders opens a second matrix.

1. **The vehicle is left out.** Start combat A and click `fore`/`fore`.
   **Observable:** an info notice names the vehicle; one surprise card posts
   with the monster and both characters and no vehicle row; the matrix closes;
   `combat.getFlag("acks", "initDone")` is true; `combat.pools.friendly`
   still lists the vehicle. Without the prune, the click rejects reading
   `surpriseothers` and the matrix stays open with nothing said.
2. **A side left empty.** Start combat B and click `fore`/`fore`.
   **Observable:** the info notice names the vehicle; an error notice says the
   Adventurers side has no combatant with surprise figures; no unhandled
   rejection; no card; the matrix stays open and `initDone` is unset.
3. **A cell where neither side rolls.** In the same matrix click
   `forelos`/`forelos`.
   **Observable:** the matrix closes and `initDone` is true.

**Teardown.** Close any dialog the combat start opened; closing the
declaration confirm now unsets `initDone` and lifts Surprised from the
combatants ("A cancelled declaration", below). The actors and the
scene stay; the two combats and the card stay until the next walk retires
them.

## A cancelled declaration

Covers `patches/combat-start.mjs`. One GM seat, which reloads in step 4.
`tools/live/lib-combat-start.mjs` walks the section
(`node tools/live/run.mjs lib-combat-start`). The defect is the system's start
storing `flags.acks.initDone` before it asks the declaration confirm, so a
Cancel or the window's X leaves the combat at round 0 with the flag set and the
Surprised statuses the matrix applied still on the actors.

**Fixtures, kept and found again by marker (`flags.world.fixture`), built
carrying it where none stands:** the previous section's `lib/surprise-pc-a`,
`lib/surprise-pc-b`, `lib/surprise-monster` and `lib/surprise-scene`, each
character and the monster with a linked token on the scene, the characters'
tokens friendly and the monster's hostile (the walk writes the dispositions at
its start). The combats are a create path: `lib/combat-start-cancel`,
`lib/combat-start-yes` and `lib/combat-start-abandon` each hold the three tokens'
combatants, and a walk retires its last run's and builds them again
(`api.retire`, then `api.fixture`). Each step clears Surprised from the three
actors before it begins.

**Drive mechanics.**
- `combat.startCombat()` opens the matrix; poll `foundry.applications.instances`
  for the instance whose `options.combat` is that combat before clicking. A
  second call before the first renders opens a second matrix.
- Make the roll certain: set `input[name='friendlyGlobalMod']` and
  `input[name='hostileGlobalMod']` to a large negative figure before the click, so
  every combatant is surprised whatever the die shows. The cell is
  `[data-action='rollSurprise'][data-adventurer-status='fore'][data-monster-status='fore']`,
  which rolls both sides.
- The declaration confirm is a `DialogV2`: find it in
  `foundry.applications.instances` as the one that offers both a
  `button[data-action="yes"]` and a `button[data-action="no"]` (Cancel); close
  any other left open first, then press one of the two. The window's X is
  `[data-action="close"]` in its header, and `dialog.close()` is the same path.
  Poll for the dialog; it opens after the matrix's chat cards post.
- Every reading polls about 5 seconds: the patch's cleanup runs after the
  prompt resolves, and its writes land when the server replies.

1. **Cancel.** Begin Combat on `lib/combat-start-cancel`, click the cell with
   both modifiers set, and press Cancel in the confirm.
   **Observable:** within the poll, round 0, `combat.getFlag("acks", "initDone")`
   unset, and no combatant's actor carries `surprised`. Before the Cancel, with
   the confirm open, all three actors carry `surprised` and `initDone` is true.
2. **The X.** The same on `lib/combat-start-cancel`, closing the confirm with its
   X.
   **Observable:** the same as step 1.
3. **Yes.** The same on `lib/combat-start-yes`, pressing the confirm's Yes
   button.
   **Observable:** round 1, `initDone` true, and the three actors still carry
   `surprised`.
4. **An abandoned start.** On `lib/combat-start-abandon`, Begin Combat, click
   the cell with both modifiers set, and with the confirm open reload the GM
   seat. When it is ready again, call `combat.startCombat()` and read before the
   new matrix is clicked.
   **Observable:** `initDone` is unset and no combatant's actor carries
   `surprised`, with a matrix open and no cell clicked. A read taken before the
   reload shows both set, which is the state the reload strands.

**Teardown.** Close the matrix the last step opened. The actors and the scene stay,
with the three combats until the next walk retires them; the actors carry no
Surprised after step 4, and step 3's are cleared by the next run's first action.

## A deposit at a place the seat does not own

Covers `storage.mjs` `stash` and `retrieve` where the move is handed to the GM
(`askJudge`, `moveForSeat`). Two seats, each a driver session of its own: the
GM builds the fixtures and holds the ledger, and every step is made from the
PLAYER seat.

**Fixtures (as GM, each id recorded with `api.track`):**
- "Relay Depositor", a `character` the Player seat owns, carrying a `money`
  row (`coppervalue` 100, quantity 3500) and two plain `item`s.
- "Relay Other", a `character` only the GM owns, carrying one plain `item`.
- "Relay Abbey", a `acks-extras.location` with `ownership: {default: 2}`,
  made a place with `setProvider`. Give it three rows by
  `createEmbeddedDocuments`, each stamped under `flags["acks-extras"].storage`:
  a house row (`ownerUuid` the lib's `money.HOUSE_OWNER`) with
  `retrievable: true`, a house row without it, and a row whose `ownerUuid` is
  Relay Other's.
- Pin the abbey to the depositor (`location.reach.setPinnedPlace`), so it
  lists under *Kept elsewhere* and is within reach.

**Drive mechanics.**
- The creating user is stamped at OWNER on everything the GM makes, and reach
  skips a Judge's ownership: [../location/TESTING.md](../location/TESTING.md),
  Core drive mechanics. For the out-of-reach step unpin the place.
- **Let both pages go quiet before timing anything.** For about a minute after
  `ready` each page reads the library's books, and a relayed move resolves
  seconds late while it does. Poll for the state a step expects; a fixed wait
  followed by one read reported a finished retrieval as half made.
- The stash dialog's form names its fields `pick_<item id>` and
  `qty_<item id>`, and its confirm is `button[data-action="ok"]`.
- The no-GM step needs the GM's driver closed. Wait for the Player page to go
  quiet first: a page still reading books answers the question later than a
  thirty-second bound. Then close the driver, wait for
  `game.users.activeGM` to read null on the Player seat, and on reconnecting
  `api.track` the fixture uuids again: the ledger lives in the driver handle.
- **A player's two surfaces are both on the character.** The place's own
  sheet gives a player no Storage tab. The system's character sheet carries
  one this module injects: build it from the entry of
  `CONFIG.Actor.sheetClasses.character` that is not this module's, render it
  and click `.acks-location-storage-anchor`. The place is `[data-place-uuid]`
  inside `.acks-location-storage-tab`, its controls
  `[data-acksl-action="deposit"]`, `"retrieveAll"` and, on a row, `"retrieve"`
  beside `input[data-pick^="qty-"]`.

1. **No GM connected.** With the GM's driver closed, press the abbey row's
   Deposit on the depositor's Equipment tab, tick the coin, type 3000, confirm.
   **Observable:** the "A GM must be connected" warning, the purse still at
   3500, the abbey's rows unchanged.
2. **The deposit.** With the GM back, do the same, ticking one plain item too.
   **Observable:** the purse reads 500 and the item is gone from the
   character; the abbey holds a 3000 coin row and the item, both stamped with
   the depositor's name; the row under *Kept elsewhere* counts them; no
   notification on the GM's seat.
3. **The system's sheet.** On its Storage tab, type 1000 beside the coin row
   and press that row's Retrieve; then press the place's deposit control and
   tick the other plain item.
   **Observable:** the purse reads 1500 with 2000 left at the abbey; the
   second item leaves the character and is kept under the depositor's name.
4. **Taking it back.** Press Retrieve all on the abbey's row of the
   depositor's Equipment tab.
   **Observable:** the purse reads 3500 in one row, both items are back, the
   abbey holds nothing of the depositor's, and the row (still pinned) reads
   empty and offers no Retrieve.
5. **What a relayed retrieval takes.** From the console,
   `acksExtras.lib.storage.retrieve(abbey, depositor, [{id}])` for each of the
   three stamped rows, then for the marked house row together with Relay
   Other's.
   **Observable:** the marked house row arrives; the unmarked one, Relay
   Other's and the mixed request each resolve `{ok: false, reason:
   "permission"}` with the ownership warning, and move nothing.
6. **A forged request.** `const {executeAsGM} = await
   import("/modules/acks-extras/scripts/lib/sockets.mjs")`, then
   `executeAsGM("libMoveGoods", {kind: "stash", sourceUuid: <Relay Other>,
   targetUuid: <abbey>, spec: [{id: <its item>}], requestUserId: null})`.
   **Observable:** `{ok: false, reason: "permission"}`, and the item still on
   Relay Other.
7. **Out of reach.** With the pin removed,
   `acksExtras.location.reach.depositReach(depositor, abbey)` reads
   `notYours` on both seats. Call `storage.stash(depositor, abbey, [{id:
   <coin>, quantity: 10}])` from the player's console.
   **Observable:** `{ok: false, reason: "outOfReach", why: "notYours"}`, the
   reach refusal as a warning on the Player seat naming the character and the
   place, the purse unchanged, nothing on the GM's seat.

**Teardown.** `api.sweepTracked()`, which takes the abbey's rows with the
abbey.

## A mount bound by a drop

Covers `mount.mjs` `registerMountDrop` and `ride`, and the character sheet's
Mount line. Made from the PLAYER seat on this module's character sheet.

**Fixtures (as GM, each id recorded with `api.track`):**
- "Mount Rider", a `character` the Player seat owns, carrying one plain
  `item` ("Mount Rope", `weight6` 6).
- "Mount Horse", a `acks-extras.animal` the Player seat owns, with
  `system.animal.mountable: true` and a load of your own invention under
  `flags["acks-extras"].extras.load.normal`.
- "Mount Beast", a `monster` the Player seat owns.

**Drive mechanics.** A drop is a `DragEvent("drop", {bubbles: true,
cancelable: true, dataTransfer})` whose `DataTransfer` carries the drag
payload as `text/plain` JSON (`{type: "Actor", uuid}` or `{type: "Item",
uuid}`), dispatched on the target sheet's `.window-content`, or on the element
a step names. An animal left at the schema's `mountable: false` is still
mounted and raises the not-marked-mountable warning beside the notice.

1. **On foot.** Open Mount Rider on the Equipment tab.
   **Observable:** the Mount rule with its on-foot hint and no row.
2. **The drop.** Drop Mount Horse on the rider's sheet.
   **Observable:** one notice naming both; `lib.mount.mountOf(rider)` is the
   horse and `riderOf(horse)` the rider; the rider's `henchmenList` is
   unchanged; the Mount row names the horse, reads what it bears against what
   it can, and carries Dismount and Open.
3. **Kit to the mount.** Drop Mount Rope from the rider onto the horse's
   sheet.
   **Observable:** one rope, on the horse; the rider's
   `system.encumbrance.value6` falls by 6; the horse's load is unchanged,
   because it bears the rider's kit either way.
4. **Kit back.** Drop the rope from the horse onto the rider's sheet.
   **Observable:** one rope, on the rider, and the Mount row reads the same
   figure `lib.capacity.loadStone(horse)` does.
5. **The line follows the mount.** As GM, create a heavy `item` on the horse.
   **Observable:** the row on the Player seat reads the new load without the
   sheet being touched.
6. **Dismount.** Press the row's Dismount.
   **Observable:** `mountOf(rider)` is null and the hint is back. Drop the
   rope on the horse again: the rider keeps theirs and the horse gains one,
   the system's own copy.
7. **A monster.** Drop Mount Beast on the Mount line (`[data-mount-drop]`).
   **Observable:** the notice, and the row naming the beast with no "of"
   figure, its load being unstated. The row's name opens the beast's sheet.

**Teardown.** `api.sweepTracked()`. Deleting a mount clears its rider's
binding.

## An unlinked token in the carry

Covers `attachment.mjs` `attachedTo` and its index for unlinked tokens, and
through them `mount.riderOf`, a vehicle's passengers and draft, and the mounted
overlay's damage prompt. Read from the Gamemaster, Assistant Gamemaster and
Player seats, joined from one capture script.

**Fixtures (as GM, each recorded with `api.create`):** a scene created with
`active: false, navigation: false`; three `monster`s with
`prototypeToken.actorLink: false` ("Cavalier", "Goblin", "Ox"); two
`acks-extras.animal`s ("Steed", "Steed2") with hit points set; a `character`
"Hero" owned by the Player seat; an `acks-extras.vehicle` "Wagon". Turn on
"Overlay: mounted saves" and put it back after.

**Drive mechanics.**
- Place tokens as the mounted overlay's drive notes say
  (docs/equipment/TESTING.md). Tokens embedded in the fixture scene go with
  it, so only the scene is tracked. A bound token "pasted" is that placement
  with `delta.flags["acks-extras"].attachedTo` written into the `toObject()`
  data before `createEmbeddedDocuments`.
- Read a token's own binding from `tokenDoc._source.delta.flags`, which is
  what the index reads. `token.actor.getFlag` also answers a flag the token
  only inherits.
- `tokenDoc.update({delta})` and `tokenDoc.update({actorLink: true})` raise
  `updateToken`, and no `updateActor`, on the seat that makes them (measured
  on the Gamemaster seat). `token.actor.update` and `token.delta.update` raise
  `updateActor`.
- Count the damage prompts as the mounted overlay's drive notes say.

1. **A token rides a world mount.** `mountActor(cavalierToken.actor, steed)`.
   **Observable:** the token's delta holds `{uuid: steed.uuid, role:
   "rider"}`; `riderOf(steed)` is `<token uuid>.Actor.<cavalier id>` on all
   three seats; `lib.capacity.loadStone(steed)` rises from 0; the steed's
   sheet names the cavalier.
2. **Its damage prompts the token's rider.** Lower the steed's hit points from
   the Gamemaster and the Assistant Gamemaster seats.
   **Observable:** one prompt per fall, naming the cavalier.
3. **A new rider unseats it.** `mountActor(hero, steed)`, then the token again.
   **Observable:** the token's delta binding is gone and `riderOf(steed)` is
   the hero on all three seats; mounted again, the hero rides nothing.
4. **A paste.** Place a second cavalier token already bound to Steed2.
   **Observable:** `riderOf(steed2)` is the new token's actor on all three
   seats with no reload, and Steed2's fall from the Assistant Gamemaster seat
   prompts once.
5. **Through the token document.** Place a goblin token and give it the
   binding with `tokenDoc.update({delta: {flags: …}})`, as a passenger of the
   wagon.
   **Observable:** `attachedTo(wagon, "passenger")` lists it on all three seats.
6. **Two copies board.** Place a second goblin token and `attach` it as a
   passenger.
   **Observable:** two distinct uuids, neither the goblin's world uuid.
7. **A world actor counts once.** Attach Ox as draft, then place two Ox tokens.
   **Observable:** `attachedTo(wagon, "draft")` is `[ox.uuid]`, once.
8. **Linked since.** `tokenDoc.update({actorLink: true})` on the second goblin.
   **Observable:** one passenger left, the first goblin token.
9. **The rider's token deleted.** Delete the Steed2 rider's token.
   **Observable:** `riderOf(steed2)` is null on all three seats, and its fall
   prompts nobody.
10. **The mount deleted.** Delete Steed.
    **Observable:** the cavalier token's delta binding is gone, and its
    `mountOf` is null.

**Teardown.** Put the overlay setting back, then `api.sweepTracked()`. Steed
reads as `missing`, deleted by step 10.

## A field an effect changes, on the system's sheets

Covers `patches/stored-inputs.mjs`. One GM seat; the helmet overlay need not
be on, since a hand-made effect on the same field is the same write path.

**Fixtures (each tracked):** a `character` holding an Active Effect that
adds −1 to `system.surprise.avoidsurprise`, and a weapon; a `monster`
holding the same effect.

**Drive mechanics.**
- The system's character sheet is minified. Find it with
  `Object.values(CONFIG.Actor.sheetClasses.character).find(s => s.id.startsWith("acks.") && s.cls.DEFAULT_OPTIONS?.classes?.includes("character-v2")).cls`
  and render `new Cls({document: actor})`.
- A real form submit is a value set on `input[name="system.hp.value"]` and a
  bubbling `change` event: the sheet submits the whole form on change.
- Read `actor._source.system.surprise.avoidsurprise` (stored) beside
  `actor.system.surprise.avoidsurprise` (in force).

1. **The input shows the stored value.** Open the system's character sheet.
   **Observable:** the Avoid Surprise input reads 0 and carries the
   `acks-extras-overridden` class, and its tooltip names −1.
2. **Equipment changes write nothing.** Unequip and re-equip the weapon three
   times with the sheet open.
   **Observable:** stored stays 0.
3. **A save of another field does not compound it.** Lower hit points twice
   from the sheet.
   **Observable:** stored stays 0 and in force stays −1. Without the patch,
   stored reads −1 and then −2.
4. **A deliberate edit lands as typed.** Set Avoid Surprise to 1.
   **Observable:** stored 1, in force 0, the tooltip names 0.
5. **Monster sheets.** Open the monster with each registered monster sheet.
   **Observable:** on the system's monster sheet and the module's full monster
   sheet, the input reads 0 and the tooltip names −1.
6. **The Follower Card.** Add a second effect to the character, +1 to
   `system.scores.str.value`, and open the card
   (`Object.values(CONFIG.Actor.sheetClasses.character).find(s => s.id === "acks-extras.FollowerCardSheet").cls`).
   Lower hit points twice from the card.
   **Observable:** the STR input reads the stored score with the
   `acks-extras-overridden` class and a tooltip naming the score in force, and
   the stored score is unchanged after both edits. Without the call, it rises by
   one per edit.

**Teardown.** Delete both actors by their tracked ids.

## A weapon's two-handed die, and the check that writes it

Covers `lib.twoHandedRow` (MODEL.md, "A weapon's two-handed die follows its
imported row"). One GM seat. Every name and die below is invented; the rows
are the stamped modes the importer writes, built by hand, so no book is
needed. `tools/live/lib-repair-checks.mjs` walks steps 1–6.

**Fixtures,** found by marker with `api.fixture(marker, "Item", data)`. The
check's fix rewrites them, so each step that needs a shape asserts it by
writing it first (`item.update({"system.damage.alternate.formula": …})`):
- `lib/two-handed-row`: a world weapon whose `flags.acks-extras.weapon.modes`
  holds a melee mode (`damage` "1d7") and a mode with `grip: "two-handed"` and
  `damage` "1d11", storing alternate "1d5".
- `lib/two-handed-row-none`: a world weapon whose modes hold the melee mode
  alone, storing alternate "1d5".
- `lib/two-handed-row-free`: a world weapon with no `weapon.modes` flag,
  storing alternate "1d5".
- `lib/two-handed-row-bearer`: a character holding a copy of the first
  weapon, created with the embedded item carrying the same flag and alternate
  "1d5" (`actor.createEmbeddedDocuments("Item", [data])`; `api.track` the
  embedded item's uuid from the result).
- Step 6's, which no step rewrites. `lib/weapon-alternate-blank`: a world
  weapon with an invented name, `system.size` "medium", `system.melee` true, a
  base die of "1d7" and no `alternate` key; setup is its subject, so the step
  retires it and builds it again, and so for the stamped one below. `lib/weapon-alternate-stated`: the control,
  the same with alternate "1d9". `lib/weapon-alternate-stamped`: the same as
  the first, created carrying `system._schemaVersion` at the system's current
  schema (`CONFIG.Item.dataModels.weapon` is the model; the version is
  `game.settings.get("acks", "systemSchemaVersion")`), which the system keeps
  on a creation datum that states one.

1. **The scan.** `scanRepairs({only: "lib.twoHandedRow"})` from
   `scripts/lib/repair.mjs`.
   **Observable:** the fixtures' findings are the first, the second and the
   bearer's copy, each fixable. The detail of the first reads stores 1d5, row
   1d11, and the second's names none for the row. The free weapon is absent.
   In a world holding other imported weapons the scan lists those that
   disagree too: read only the fixtures' keys.
2. **The window.** `acksExtras.lib.repair.open({only: "lib.twoHandedRow", scan: true})`,
   tick the three fixtures' rows and press *Fix selected*.
   **Observable:** each row names its stored die and its row's die, the
   whispered report counts three fixed and none failed, and a rescan lists
   none of the fixtures.
3. **The write.** Read the three items back.
   **Observable:** the first and the bearer's copy store "1d11", the second
   stores "", the free weapon still stores "1d5", and no other field of any of
   them changed (`system.damage.base.formula` still "1d7").
4. **The sheet.** Open the first weapon's sheet.
   **Observable:** its alternate damage field reads 1d11, and the second
   weapon's reads empty with no second grip offered.
5. **No stamped-record check.** Retire the fixtures an earlier recipe kept
   for the check core 14.2.0's migration made unnecessary, each by its marker
   with `api.retire(marker, kind)`: the characters `lib/legacy-stamped-fighter`
   and `lib/legacy-stamped-kit`, and the world weapon
   `lib/legacy-stamped-loose`. A marker that finds nothing prints "none
   standing" and is not a failure. Then open the Repair window with no filter
   and no scan: `acksExtras.lib.repair.open({})`.
   **Observable:** the retire sweeps remove or miss each and refuse none; the
   window holds an `article[data-check]` for `lib.twoHandedRow` and for
   `lib.strandedCoin` (the control that proves it rendered), none for
   `lib.stampedRecords`; `acksExtras.lib.repair.checks()` lists no such id; and
   `scanRepairs({only: "lib.stampedRecords"})` answers an empty list.

6. **An absent alternate loads blank** (`patches/weapon-alternate.mjs`).
   `api.retire("lib/weapon-alternate-blank", "Item")`, then
   `api.fixture` builds it from data that names no alternate; the stamped
   weapon is retired and built the same way, and the stated one is found by
   its marker and brought to alternate "1d9" first.
   **Observable:** on the blank weapon, `_source.system.damage.alternate.formula`
   is "" (the base still "1d7"), `system.getDamageModes("melee")` holds one
   mode, and its sheet's alternate damage field is empty with no second grip
   offered. The stated weapon, alternate "1d9", offers two modes and its field
   reads 1d9 (the control that proves the patch blanks only what is absent).
   The stamped weapon stores "" too, and its sheet and the attack's grip
   choice offer no second grip. The schema field
   `CONFIG.Item.dataModels.weapon.schema.getField("damage.alternate.formula").initial`
   is "", and the same field of `damage.base.formula` is not.

**Teardown.** None: the fixtures stay; the next walk writes their alternates
back before step 1, and step 6 retires and builds its blank weapon again.

## An image whose file is gone, and the check that replaces it

Covers `lib.missingImages` (`missing-images.mjs`, `repair-checks.mjs`).
`tools/test-repair-checks.mjs` holds the scan, the update and the fix against a
stand-in server: every kind's image fields, one `HEAD` per distinct local file,
a definite 404 as the only "missing", the kind's default image and the actor's
image for token art, one update per document, a key gone before the fix, and
the kinds listed and never offered. No fixture and no step here: the check is
driven offline.

**Platform facts** only a real core and server answer, asserted by
`tools/live/window-contract.mjs`, section "image platform facts", on the GM
seat: a `HEAD` for a dead path under the world's folder answers a plain 404
with no redirect, and 200 for a present core icon; `DEFAULT_ICON` is a
non-empty string on the live `Actor`, `Item`, `ActiveEffect`, `Macro`,
`RollTable` and `Token` classes and absent on `TableResult`, `Scene`,
`JournalEntryPage` and `Level`. The dead path is built under
`worlds/<world id>/` and names nothing: never upload or delete a file.

## A group body moved between scenes

Covers the roster's `deleteToken` hook (GROUPS.md, "A deleted body, and a
moved one") and `replacementToken`. Driven by a script over the capture
driver, from the Gamemaster and from the Assistant Gamemaster, each on its
own port; no walk in `tools/live` covers it.

**Fixtures**, each `api.create()`d or `api.track()`ed:
- Scenes A and B with a departure Region on A that teleports to an arrival on
  B: docs/formation/TESTING.md, "A teleport between scenes", lists the shapes.
- A `monster` source with `system.hp.hd` set, and an `acks-extras.group`
  actor. `groups.addStack(group, source, {count: 3})`, then
  `groups.deploy(group, A, {stackKey, count: 2, x, y})` away from the
  departure. Track each token it returns, and the stack's base actor
  (`group.system.stackOf(key).template.uuid`) when it is not the source.
- The second body's actor at 0 HP: `token.actor.update({"system.hp.value": 0})`.

**Drive mechanics.**
- A seat other than the one that deployed hears the tokens over the socket.
  Before it moves one, wait until `fromUuidSync(uuid)` resolves on that seat.
- The roster is `group.system.toObject().stacks[].roster`, each record's
  `state` and `tokenUuid`, beside the stack's `size.current`.

1. **A moved body stays deployed.** From the seat under test, move the first
   body into the departure with `tokenDoc.update({x, y})`. Poll B for a token
   whose `flags.acks-extras.member` is the body's member key and
   `api.track()` it.
   **Observable:** the record is `deployed` and its `tokenUuid` is the
   arrival's. `size.current` is 3.
2. **A fallen body moved is not a casualty.** Move the second body the same
   way.
   **Observable:** as step 1, and `size.current` is still 3.
3. **A recall gathers them from where they stand.** `groups.recall(group)`
   with no scene.
   **Observable:** it returns `recalled: 2` and `casualties: 1`, and B holds
   no token flagged for the group. The fallen body arrived at 0 ("A token
   created again under its own id", step 1), so its record reads `dead` and
   `size.current` is 2. The other reads `materialized`.
- **To see the mechanism:** an observer `deleteToken` hook on the primary GM
  reads `options.replacements[oldId]` as the arrival's uuid, and
  `fromUuidSync` of it resolves inside the hook. Unfixed, step 1 left the
  record `materialized` with an empty `tokenUuid`, and step 2 recorded the
  body `dead` and the stack at 2.

**Teardown.** `api.sweepTracked()`. The originals on A, and the arrivals the
recall deleted, sweep as missing.

## The band in the header, and the marker test

`header-band.mjs` is walked by its first user's recipe,
`docs/domains/TESTING.md`: step 13 reads one band, in the window header,
after every re-render, and step 11 reads it on a player's seat, whose header
the GM's controls do not crowd. `isMarkerActor` and `sceneOccupants` over a
domain's, an organisation's and a place's tokens are step 18 there, and are
pinned offline in `tools/test-poi.mjs`.

Formation reads the same test, and no driver walks it yet. On a scene, put a
character's token and a domain's token, select both, and press the
character's token HUD "add to party". *Observable:* the party gains the
character alone. Open the domain token's HUD. *Observable:* it has no
form-up press. Track the party the press made from `getFormations()`, read
back after it, and `api.sweepTracked()`.

## A group stack's count holds until its button reads it

Fixtures: a disposable group with two stacks (`groups.addStack(group, source,
{count})` twice, from disposable sources). Open its sheet and arm
`updateActor` and `renderGroupSheet` counters.

1. Type a different count in each stack's row, with a `change` on each.
   *Observable:* no write and no render.
2. Change the second stack's current headcount.
   *Observable:* one write and a redraw, and each row still shows its own
   count.
3. Press Record casualties on the first stack.
   *Observable:* its headcount drops by exactly that row's count, and the
   second stack's is unchanged.

Teardown: delete the group and its sources by id.

## The encounter group

The walk is `tools/live/group-encounter.mjs`: every step below on a GM seat and a
Player seat, under a recorder added before reload. The rules it exercises are
`GROUPS.md`, "The Roll", "A row moved between groups" and "The reveal". Every line in
it is invented.

Fixtures, found by marker: the monsters `lib/encounter-lined` (both lines, both
sides, a lair chance), `lib/encounter-units` (a wilderness wandering side in units),
`lib/encounter-mute` (no count), and `lib/encounter-front` and `lib/encounter-behind`
(two different hit dice); the groups `lib/encounter-band`,
`lib/encounter-second`, `lib/encounter-from`, `lib/encounter-into` and
`lib/encounter-unlinked` (`prototypeToken.actorLink` false); the family `lib/encounter-family`, one axis of two options whose flags carry
the lines; and the scene `lib/encounter-scene`, with the tokens placed on it. Each
section writes the lines and empties the group it needs first, since a kept fixture
holds what the last walk left. The walk tracks the cards, the group Make Encounter
creates, its token and the monster a family generates, and sweeps them by id. The
bodies a drag places are tracked too. Recall folds them back, so a clean run's sweep
reports them as not found, and removes them only where the walk died first.

Drive mechanics: the drop is a `DragEvent` carrying a `DataTransfer` on the sheet's
root. A row's drag is a `dragstart` on `.stack-grab`, which writes the transfer, then a
`drop` on `#board` with that transfer and `clientX`/`clientY` from
`canvas.clientCoordinatesFromCanvas`, plus `shiftKey` or `altKey`. The handler writes
the transfer before its first await, so it can be read back at once. A row moved is
that `dragstart`, then a `drop` with the same transfer on the other sheet's root, or on
one of its stacks. A forged drop writes the transfer itself, for a seat with no grip. A
row's Roll is
`[data-stack-key="<key>"] [data-action="rollEncounter"]`. The
dialogs are found in `foundry.applications.instances` by `.acks-lib-group-roll`, their
selects set and `[data-action='ok']` clicked. Two counts typed in one stack wait for
the first to land: `patchStack` reads and writes
the whole array, so a second patch read before the first lands writes over it. A
token's art is read from `_source`, because a texture change tweens on the document
and an immediate read holds the old path beside the new name.

1. **A drop.** Open a bare group, then drop a monster.
   *Observable:* no Roll and no reveal before the drop, a Roll on the new row after
   it, and no purse, troop type or loyalty on a band of monsters until the category
   is Mercenaries.
2. **The Roll.** Press the row's Roll and answer the dialog.
   *Observable:* the dialog is titled for that monster, with its line read out. The
   count lands in the side's range in both counts, the roster stays empty, and the
   noun, the reveal and the token defaults are written. One card reaches the Judges
   with no rolls attached, showing the formula, the dice and the page, and a Player
   seat shows nothing of it. The count's tooltip says where it came from.
3. **A hand.** Raise a rolled count, then roll again.
   *Observable:* the tooltip says a hand changed it, and a Roll replaces it. A noun
   typed by hand stands, and a noun a roll wrote is replaced.
4. **The lair chance.** Choose By lair chance.
   *Observable:* the card shows the d100 first, and the formula rolled is the side
   the card names.
5. **The monster beside it.** Add a stack with no count and one with a side in units.
   *Observable:* the rows read Roll again, nothing and Roll. A press on the side in
   units warns, naming the monster, and writes nothing. A press on its other side
   sizes that stack alone, on a card that names it alone, and leaves the group's noun.
   A re-roll of the first monster leaves the second's count and roll standing.
6. **No Roll to press.** Set a count by hand on an empty stack, then zero both, then
   drop a creature whose every side is in units.
   *Observable:* the hand's row has no Roll and says so, zeroing brings the Roll back,
   and the units row has no Roll and names its sides.
7. **A body out.** Press Individuate, and in a second pass Record casualties.
   *Observable:* that row's Roll refuses before any dialog, naming the stack, and a
   second monster's Roll still writes its own stack.
8. **The token.** Place a token and view the scene on both seats.
   *Observable:* a Player reads the noun over the mask. The Judge's nameplate reads
   the name and the count, and follows a count that changes. At The name and the
   count, both seats read that and the art, and turned back it masks again.
9. **Make Encounter.** Press it on the monster sheet.
   *Observable:* a group opens, holding the creature, filed under Encounters, masked,
   linked and hostile, and a token placed before the Roll gives nothing away. The
   group's `reveal` and `isNew` are on the document at its `createActor` hook (a
   one-shot observer on the hook, never a delete list, reads `_source.system`). A
   player who owns a monster is not offered the tool.
10. **The Player seat.** Grant Observer, then Owner, on a group.
    *Observable:* an Observer has no field and reads the row's count as text, and an
    Owner has the counts. Neither has a Roll or the reveal. An Owner who cannot create
    tokens has a grip that names the move alone and no Deploy, and a drop on the map
    warns and places nothing.
11. **Two windows.** Open two groups' sheets and both dialogs at once, then two rows'
    dialogs on one sheet.
    *Observable:* each drop reaches its own sheet, each dialog its own group or row,
    both rolls stand, and two presses post two cards.
12. **The type size.** Raise `--acks-fs-base` and reopen.
    *Observable:* the Roll, the reveal, its line, a stack's note and the dialog all
    grow, and neither a stack's row nor the reveal bleeds sideways, at the opening
    width or dragged down to 340. At the default type and opening width a row's grip
    and actions share a line.
13. **A family.** Drop the family and pick a variant.
    *Observable:* the stack is of that variant, and its line rolls.
14. **The scene.** Declare the scene a delve, a journey, then a settlement.
    *Observable:* the dialog opens on dungeon, wilderness and wilderness. A kept party
    on an undeclared scene gives its mode's line.
15. **An unlinked token.** Open the sheet of a token whose actor is its own copy.
    *Observable:* the Roll refuses and says where to press it.
16. **A row to the map.** Give a stack seven bodies. Press the row's Deploy at a Count
    of 2 and Recall, so two rest on records under the row, then drag its grip onto the
    scene. Recall, record one casualty and drag with Shift. Recall, Deploy 2 and drag
    with Alt. Then drag off the map, drag with every body out, and Recall.
    *Observable:* the row shows the art, the name, what it is and the bodies with no
    record, and every field on it names itself. Deploy takes its Count. The drag
    carries the stack and no count, and all seven land unlinked, the two records among
    them: the first on the square under the cursor, the next beside it, the sixth
    starting a second rank, every body on record and the count unchanged. The fallen
    stays behind, and the Shift drag lands off the grid. With two out, the Alt drag
    lands the other four, hidden. Off the map, or with every body out, nothing lands.
    Recall folds them back to rest on their records.
17. **A row to another group.** Open both move groups. Roll a row on the first, shape it
    to hold a wounded record, a fallen body, a detached one and pristine bodies, and drop
    it back on its own sheet. Then drop it on the second, which holds a row of another
    creature.
    *Observable:* its own sheet moves nothing and says nothing. On the other, the drag
    carries the group and the stack and no count, the row stands whole, its counts, roll
    and tooltip kept, the record reading its hit points, the fallen and the detached
    beneath it. Its own row is gone. Each sheet's total equals the sum of its rows and
    the stored total, and the seat hears what moved and where.
18. **A row that merges.** Give the first group a row of the same creature, one fallen
    and two records, and drop it on the OTHER creature's row.
    *Observable:* it joins its own creature's stack anyway. Both counts add, the fallen
    stay counted, the records read the next numbers with their hit points kept, and the
    totals agree.
19. **A body on the map.** Deploy one body of a new row, wound its token, drag the row
    across, press Recall and drag it again. Then drag the joined row onto the map and
    press Recall on that group.
    *Observable:* the first drag warns to recall it and neither group changes by a
    field. The second crosses, the wound in the record. From the new group every
    record names the token carrying its own key, the body deploys wounded, its token's
    flags naming that group and stack, and Recall folds it back there.
20. **A Player seat.** Owner on both, then Observer of the target, then Observer of the
    source with a forged drop, and a monster dropped on an Observer's sheet.
    *Observable:* the Owner's grip names the move alone and the row crosses, both of that
    seat's sheets agreeing. An Observer of either side is told which group it cannot
    edit, and neither group changes. An Observer of the source has no grip. An
    Observer's sheet takes a row's drop and no other.
21. **The raised type size.** Raise `--acks-fs-base`, reopen both sheets, drag the
    target down to 340 and move a row into it.
    *Observable:* the row lands and the totals agree, the drop hint grows, and nothing
    bleeds sideways or leaves the sheet.
22. **An unlinked token's sheet.** Drop a row on a token's own copy.
    *Observable:* it warns where to move it from, and the row stays.
23. **A group's first row removed.** Drop the two monsters of different hit dice on an
    empty group, press the first row's ✕, drop the first monster back, press that later
    row's ✕, then the last row's.
    *Observable:* the group's stored `system.hp.hd` reads the first row's, then the row
    that took its place, and neither of the later presses changes it.

Recall folds the bodies of 19 as it does those of 16, so a clean run's sweep reports them
as not found.

Teardown: the swept ledger. Everything else stays for the next walk.

## A group token in a fight

Covers `scripts/lib/group-combat.mjs`, `GROUPS.md`, "In a fight". Not driven by a
script yet; walked by hand on the GM seat, and a Player seat is checked at 7.

Fixtures, kept and found again by marker (`flags.world.fixture`): the group
`lib/encounter-band` (linked), the monsters `lib/encounter-front` and
`lib/encounter-behind`, and the scene `lib/encounter-scene`, all from "The encounter
group". The band's token on that scene is found by `actorId` and the marker
`lib/encounter-band-token`, and built there with the band's actor if none carries it.
The walk asserts the shape at its start: the band holds exactly two stacks, one over
each monster, sized 3 and 2 by the sheet's count fields, with no record and no body on
a scene, and its token is visible and carries no `groupCombat` flag. A combat each step
needs is created by the step and tracked (`api.track`) for the sweep. Delete nothing
else.

Drive mechanics: a token joins a combat from the token HUD's combat toggle, which is
`TokenDocument.toggleCombatant` on the placed token; scripted, call
`token.toggleCombatant()` on the GM seat so the hook fires as it does for a click, and
read the result only once it has stopped changing (the hook works through several
writes). End the combat with `combat.endCombat()` or `combat.delete()`.

1. **Adding the token.** With no combat in the world, press the combat toggle on the
   band's token. Open the Combat Tracker.
   *Observable:* one combatant per body, five in all, each named for its monster and
   standing on a square of the scene, the first on the band's own square and the rest
   five abreast from it, the second stack after the first. The band has no combatant of
   its own. Its token is hidden and its `groupCombat` flag names the combat.
2. **The end.** End the combat.
   *Observable:* no body stands on the scene, the band's rosters read every body at
   rest, its token is visible and the flag is gone.
3. **A wound and a fall.** Add the token again, set one body's hit points to 0 and
   another's to a wound on their tokens, and end the combat.
   *Observable:* the band's headcount is one lower, the fallen body's record reads dead
   with the note, the wounded body's record keeps its hit points, and the token is
   visible.
4. **Gathering early.** Add the token, then toggle the band's hidden token into the
   same combat again (a GM still selects and toggles it).
   *Observable:* the bodies and their combatants are gone, the band's token is visible
   and the tracker holds the band's combatant alone. Toggle it twice more and the
   bodies stand again.
5. **A second combat.** With the band in the first combat, create a second and toggle
   the band's token into it.
   *Observable:* the second holds no combatant of the band, the GMs have a whisper
   saying it fights elsewhere, and the first combat is as it was.
6. **Nothing to place.** Set both counts to 0 and toggle the band's token into a combat.
   *Observable:* the GMs have a whisper, the combat holds the band's combatant, the
   token is visible, carries no flag, and no body stands.
7. **A Player seat, and two GM windows.** Seat a Player and open the GM seat in a second
   window, then toggle the band's token from the first window.
   *Observable:* five bodies and five combatants, not ten: one GM window did the work.
   The Player seat reads the five combatants and the bodies on the scene, and no band
   token.
8. **A hidden token.** Hide the band's token, toggle it into a combat, end the combat.
   *Observable:* the token is hidden at the end, as it was.
9. **The party is left alone.** Put the band in a party as a member and toggle the
   band's own token into a combat; then toggle the party's token.
   *Observable:* the first adds one combatant and places nothing; the party's own
   deploy runs as before.

Recall folds the bodies back as it does in "The encounter group", so a sweep reports
the bodies a clean run placed as not found. Teardown: the swept ledger, the combats
among it. The band's token and the rest stay for the next walk.

## Automated Animations

Covers `animations.mjs` and `diceSettled`. `tools/live/animations.mjs`
(`node tools/live/run.mjs animations`) walks all of it on both seats; the
walk's header lists its fixtures and what it restores.

**Needs on the server:** Automated Animations, Sequencer, JB2A and Dice So Nice
installed. A module folder added by hand is found at the next world launch, and
the free JB2A is about 1.6 GB. The walk turns each on for the run through
`core.moduleConfiguration` and writes the old value back, and refuses to start
while a seat that is not its own is joined.

**Fixtures** (`flags.world.fixture`): the scene `animations/scene`; the actors
`animations/attacker`, `animations/target`, `animations/creature` and
`animations/loose`; the tokens `animations/attacker-token`,
`animations/target-token` and the unlinked `animations/creature-token`; the items
`animations/sword`, `animations/blade`, `animations/bow`, `animations/sling`,
`animations/knife`, `animations/missile`, `animations/maw` and
`animations/loose-sword`. The walk builds what is missing. Nothing is deleted:
this is not a check of how a document comes to exist.

Drive mechanics:

- `actor.makeAttackThrow({item, attackType, skipDialog: true})` is the attack. The
  system replaces an `attackType` the weapon cannot make with its first kind, and
  a weapon is melee by default, so a missile fixture sets `system.melee: false`
  and `system.missile: true`, and a thrown one `system.special.thrown`.
- A fixture's name is a match: the menus find a row's name anywhere in the rinsed
  item name, and "Bite" is a row. A weapon meant to have no row carries a name
  checked against all seven menus.
- `Hooks.on("createSequencerEffect", (effect) => …)` hands the effect itself:
  `effect.data.missed`, `effect.source` and `effect.target` (placeables),
  `effect.targetPosition`, and `effect.sprite.currentTime`, whose two readings a
  moment apart show the file playing. The first effect of a page loads its file
  after the hook, so wait for the clock to pass 0 before reading it.
- `AutomatedAnimations-WorkflowStart` fires before `stopWorkflow` is honoured, so
  a stopped workflow still shows a read there. What proves the stop is no effect.
- `core.messageMode` (`gm`, `blind`) is what makes the system's card private on
  core 14, and it is the seat's own setting.
- The item sheet's button is in `sheet._headerControlButtons()`, not
  `_getHeaderControls()`, which the hook does not reach.
- Load errors need the recorder the walk adds from a second DevTools session
  before its reload, since the driver hooks the page after `ready`.
- A headless seat plays the video and shows the 3D dice, so nothing here needs
  the pane.

1. **A hit lands and a miss does not.** `Probe Sword`, tokens adjacent, at a
   natural 20 and a natural 1. *Observable:* the `Sword` row both times, `missed`
   false with the effect on the target's centre, `missed` true with it off, and
   the video's clock moving.
2. **The sheet's own button.** Press `Probe Blade`'s attack button on the
   character sheet's gear row, the system's skip-dialog key held on the click,
   at a natural 1. *Observable:* the default row and `missed` true.
3. **The control.** Take the listener off the page and throw the miss again.
   *Observable:* the card says miss and the effect is not `missed`.
4. **At range.** `Probe Bow`, tokens five squares apart. *Observable:* as step 1.
5. **The default rows.** `Probe Blade`, `Probe Sling`, `Probe Shiv` as melee,
   missile and thrown. *Observable:* the `Sword`, `Bow` and `Dagger` rows.
6. **An unlinked creature.** `Probe Maw` from the token's actor, at a natural 1.
   *Observable:* the `Unarmed Strike` row, `missed` true, the effect starting at
   the unlinked token.
7. **The target.** Move the seat's target from a `preCreateChatMessage` hook.
   *Observable:* the effect goes to the first target. Attack at nothing.
   *Observable:* no effect, nothing refused.
8. **A world actor's sheet.** `Probe Maw` from the world actor. *Observable:* as
   step 6. `Probe Sword` from `animations/loose`, with no token anywhere.
   *Observable:* no effect, nothing refused.
9. **The Judge's tool.** Press the item sheet's Automated Animations button.
   *Observable:* its menu renders on a system item.
10. **A spell.** `Probe Magic Missile` through `item.use()`. *Observable:* its own
    row, `playOnMiss` unwritten.
11. **A second seat.** The Player's rigged miss. *Observable:* `missed` true on
    both seats, the rig being on the Player's page.
12. **What is kept.** `core.messageMode` at `gm` and at `blind`, a natural 1.
    *Observable:* the card is not public, no `playOnMiss`, and `missed` false on
    both seats. Hide the attacker's token, then attack and cast. *Observable:*
    the cards post, and neither seat sees an effect.
13. **The dice.** Turn on Dice So Nice and reload. *Observable:* no load error,
    one deferral on the workflow, `diceSoNiceRollComplete` for the card, and the
    effect's start after it.

Teardown: the walk sweeps the cards it posted by id, restores the module
configuration and the message mode, and reports all three. The fixtures stay.

## Every window has a drag corner and reaches its controls

`tools/live/window-contract.mjs` walks this section on both seats, with a
recorder in the page before it loads. It is also the family's smoke pass: the
recorder stays attached and is read again after the windows have opened, every
settings menu the module registers is opened, and so are the storage manager and
one declared compendium.

**Fixtures,** kept and found by marker: `lib/window-variation`,
`lib/window-trap`, `lib/window-attitude` (observed by every seat),
`lib/window-ability` (raised to observer for every seat at the player's step, and
left so), `lib/window-spell`, the character `lib/window-trader`
holding a stack of three, `lib/window-monster`, `lib/window-domain`, the scene
`lib/window-scene` holding one door, the location `lib/window-town` holding a
market of its own, the hex scene `lib/window-hex-scene`, the party
`lib/window-party` with its token `lib/window-party-token` on that scene and the
one formation record tied to it, and one `lib/window-sheet-<type>` for each
remaining sheet type. A fixture found standing is brought to the shape a step
needs at the step's start: the town to a market with a class override, the
scene to a hex grid, the token to the formation's own.

**Drive mechanics.**

- A real drag needs a hand's steps. Core captures the pointer on its first move,
  and that move has to land on the corner, which is 11px across on a window not
  wearing `acks-ui`. A 7px step leaves it, and `pointerdown` then fires with no
  capture and no resize. The driver's 40 steps over the distance hold.
- A location with no market of its own is pruned at a GM's `ready`, so the market
  windows open on a town given one (`system.market`, written as `emptyMarket()`
  and then a class override).
- A formation is a record in a world setting, not a document. The party actor's
  create hook adopts it a moment after the create resolves, so the walk waits for
  it and makes the record itself only when none stands. The token goes on after
  the record, since the token's create hook adopts it against the record, and a
  hex is read off the token only on a hex grid.
- The restock confirm asks only whether a hex is stocked. The walk answers that
  one `getFlag` in the page for the synchronous length of the call, and writes
  nothing to the world.
- A window opened through a macro or a dialog call returns no application, so
  the walk takes the first new instance of its class from
  `foundry.applications.instances`.
- A settings menu is opened the way the Settings screen does: `new
  game.settings.menus.get(key).type()` and `render(true)`. The walk takes the
  keys from `game.settings.menus` under `acks-extras`, so a menu added later is
  walked without an edit here.
- A compendium window carries no module class and core gives it no corner, so it
  is not held to the corner and reach steps. The walk renders the pack, waits for
  `.directory-item[data-entry-id]` rows, and reads them against the pack's index.
- The recorder files each line it records under the section the walk is in
  (`P.step`), so a failure names the window group that logged it.

**Steps.** For each window: open it, read the corner, drag it with a real
pointer, shorten it, and bring every visible control into view.

1. **The corner.** *Observable:* `options.window.resizable` true,
   `:scope > .window-resize-handle` built, not `hidden`, and the top element at
   its centre.
2. **The drag.** *Observable:* the frame's size changes.
3. **A dragged size holds.** Drag the variation sheet, an auto-height window, and
   re-render it. *Observable:* the size is the dragged size.
4. **Reach.** Set the height to 150, or 300 for a tabbed sheet (MODEL, "The drag
   corner", Reach). `scrollIntoView` every visible control. *Observable:* each
   lands inside the frame, or for one taller than the view, at least 20px of it.
5. **The control.** Open `DialogV2.confirm` with no `classes`. *Observable:* no
   corner: core's dialog is left as core built it.
6. **A player's seat.** Open `lib/window-attitude` and `lib/window-ability`.
   *Observable:* each opens on its own sheet class with the corner shown, and the
   player's recorder holds no error afterwards.
7. **Every settings menu.** Open each menu registered under `acks-extras`
   (Settings tab → Game Settings → ACKS Extras, each menu's button) and walk it
   as steps 1, 2 and 4. *Observable:* the key list names the ruledata browser, the
   import manager, the market catalog and the storage manager, and each window
   passes the corner, drag and reach checks.
8. **The storage manager on a place.** Call `acksExtras.location.openStorageManager`
   with the kept market town, and walk the window as steps 1, 2 and 4.
   *Observable:* the same three checks pass.
9. **A compendium.** Render a declared pack that holds a document.
   *Observable:* the window opens and lists at least one row and no more rows than
   the pack's index holds.
10. **The recorder, read again.** After the last window and again after the image
    platform facts on the GM seat, and after the player's sheets on that seat,
    read the recorder. *Observable:* no error, uncaught error or rejection since
    the page loaded. Warnings are listed by distinct text with their section and
    never fail the walk, since core and other modules log some on every load.

**Observable throughout:** `init`, `setup` and `ready` each ran, and the recorder
holds no error.

Teardown: nothing. No window is submitted, and the fixtures stay. The one write
the walk makes to a kept fixture is raising `lib/window-ability` to observer, and
only where it stands lower.

## Tied initiative sorts the same on every seat

Covers `patches/turn-order.mjs`. The defect is two clients holding the same
combat and disagreeing on the order of a tie, so this needs a GM seat and a
Player seat open at once: the driver's two browsers, never two pane tabs. The
engine's sort is stable for a small array, so a tie is only seen to differ
across seats by changing the sequence the rows arrive in or the algorithm that
sorts them; steps 2 and 3 do each. `tools/live/lib-repair-checks.mjs` walks
steps 1, 2, 3, 5 and 6.

**Fixtures, kept and found by marker.**
- The scene `lib/turn-order-scene`, never activated.
- Four `monster` actors the GM owns, `lib/turn-order-a` to `lib/turn-order-d`,
  each with a linked token on the scene (`lib/turn-order-a-token` and so on):
  `a` and `b` hostile, `c` and `d` friendly.
- The combat `lib/turn-order-combat`, on `lib/turn-order-scene`, with a row per
  token (`lib/turn-order-a-row` and so on), the Player seat an observer of it.
- The combat `lib/turn-order-combat-reversed`, step 2's, on the same scene and
  built from the same tokens.

The walk puts each combat on that scene at its start where it has none: a
client that deletes a combat activates the one its tracker shows, and a combat
with no scene is shown on every scene.

Each run brings them to shape at its start: `flags.acks.initDone` set,
`lock-turns` cleared, every row's initiative 4, no row carrying
`flags.acks.outnumbering`, `{round: 1, turn: 0}`. The rows' ids are read, not
assumed: the expected order is hostile before friendly, and within each the
lower id first.

**Steps and what proves each.**

1. **One order on both seats.** Read `combat.turns.map(t => t.id)` on the GM seat
   and on the Player seat, and call `combat.setupTurns()` on each with libWrapper
   active. *Observable:* equal arrays, both matching the expected order, the tracker
   listing the rows in it on each seat, and `setupTurns()` returning the array with
   nothing thrown. The comparator is handed to `sort` unbound, so a throw here would
   be libWrapper's wrapper reading `this`; core would then fail on every combat
   update. The path with libWrapper disabled is a separate run of this step.
2. **Any arrival sequence.** On the GM seat, build the second kept combat
   `lib/turn-order-combat-reversed` on the scene from the same four tokens, its
   rows created in the reverse order and set to the same shape. *Observable:* its
   `combat.turns` follows the same rule as step 1 over its own rows, hostile
   before friendly and the lower combatant id first. The tie breaks on the
   combatant's id, which a second combat mints afresh, so its tokens need not
   stand in step 1's token order. (`combatants.contents` is a fresh array on
   every read, so reversing it proves nothing.)
3. **A seat on another sort algorithm.** On the Player page swap
   `Array.prototype.sort` for an insertion sort that calls the comparator the way
   a non-V8 engine would, run `combat.setupTurns()`, restore the original, and read
   `combat.turns`. *Observable:* the same order as the GM seat. Restore before any
   other call, since core sorts elsewhere. The control is the same swap on a
   page where the wrapper is not installed (the previous tag): the two seats can
   then disagree.
4. **Outnumbering.** Set `flags.acks.outnumbering` on `a` (hostile) and `c`
   (friendly). *Observable:* each sorts after the unflagged rows of its own
   disposition and every flagged row after every unflagged one; both seats still
   agree. Clear the flag.
5. **Different initiative is the system's.** Set `c` to 6 and `a` to 2.
   *Observable:* `c` first, `a` last, the rest in the tied order.
6. **End Turn follows it.** With the tied rows as in step 1, press End Turn on the
   GM seat. *Observable:* `combat.turn` goes from 0 to 1 and both seats read the
   same `combat.combatant.id`, the second row in the shared order, with the tracker's
   marker on it on each. Set `turn` back to 0 afterwards.
7. **A world that loads with a tie.** Reload the Player seat with the combat in
   place. *Observable:* after `ready` its `combat.turns` matches the GM seat
   without a further edit, and the console records no error from `init`, `setup`
   or `ready`.

**Teardown.** Nothing: the fixtures stay. Step 4's flag, step 5's initiatives and
step 6's turn are brought back by the next run's shape pass.

## A lit light sheds its radius in the scene's units

Covers `token-sync.mjs` (`lightDelta`, `visionDelta`). The defect is a radius in
feet written to a field the scene reads in its own unit, so the proof is the
stored figure beside the scene's `grid`, on a scene that is not in feet. The
`manageVision` setting is on and the seat is the primary GM.

**Fixtures, kept and found by marker.**
- The scene `lib/light-scene-mi`: square grid, `grid.distance` 6, `grid.units`
  "mi", never activated.
- The scene `lib/light-scene-ft10`: square grid, `grid.distance` 10,
  `grid.units` "ft".
- The character `lib/light-bearer`, carrying a Lantern and a flask of common oil
  and no formation, with a linked token on each scene
  (`lib/light-bearer-token-mi`, `lib/light-bearer-token-ft10`).

Each run brings the character to shape at its start: the lantern doused, both
tokens' `light` at 0/0 with no `managedLight` or `managedLightStamp` flag.

**Steps and what proves each.**

1. **Light it from the sheet.** Open the character sheet's Equipment tab and light
   the lantern from its light control, as a user does. *Observable:* the lantern
   reads lit, and the oil is spent.
2. **The foot scene.** Read `tokenDoc.light.bright` and `.dim` on
   `lib/light-bearer-token-ft10` beside `scene.grid`. *Observable:* equal to the
   lantern's figure in feet (the figure the character sheet shows for the lit
   source), with the amber colour and the torch animation.
3. **The mile scene.** Read the same fields on `lib/light-bearer-token-mi`.
   *Observable:* each equals the lantern's figure divided by 5280 and rounded to
   the field's step, so the bright radius reads 0 and the dim one 0.01; colour,
   alpha and animation are the lit set, `flags["acks-extras"].managedLight` is
   true, and `flags["acks-extras"].managedLightStamp` holds the stored bright and
   dim. A hand edit's release is walked in formation TESTING, "The column and its
   lights", step 14.
4. **Settles.** Re-render the sheet, then call `acksExtras.lib.vision.migrateWorld()`
   (or touch the actor) and count `updateToken` calls on the two tokens.
   *Observable:* none after the first write.
5. **Douse it.** *Observable:* both tokens read 0/0, colour null, no animation, and
   `managedLight` false.
6. **A yard scene.** Set the mile scene's `grid.units` to "yd" and `grid.distance`
   to 5, light the lantern again. *Observable:* bright and dim equal the feet figure
   divided by 3. Put the units back.
7. **Sight.** Place a token of a monster actor carrying Lightless Vision, sight
   enabled, on each scene (`lib/light-sight-token-mi`, `lib/light-sight-token-ft10`)
   and run the sync.
   *Observable:* `sight.range` equals the sense's feet range over 5280 to the
   step on the mile scene and the feet figure on the foot scene.

**Teardown.** Nothing: the fixtures stay. Step 6's units are put back in the step.

## The senses' printed figures are imported, and absent they show no figure

Covers `senses.mjs` (`shadowySenseRange`, `nightLightFactor`, `senseCite`), the
`senses` recipe, the character sheet's vision rows and rail light cell, and the
Formation tab's dark-sight chip. The offline proof is `tools/test-senses.mjs`
(run directly); this walks the surfaces a mock cannot reach. RR and MM both
connected to the importer.

**Fixtures, kept and found by marker.**
- The character `lib/senses-shadowy`: Shadowy Senses on its sheet and no
  recorded range, with a linked token on a scene.
- The monster `lib/senses-night`: Night Vision on its stat block
  (`flags.acks-extras.extras.vision` holding `night`; a character's ability of
  that name is not read), a linked token on a scene with a lit torch in range
  (`lib/senses-night-light`, an ambient light on that scene).
- The monster `lib/senses-lightless`: Lightless Vision on its stat block with
  no Lightless Range, and a linked token on a scene.
- A formation holding `lib/senses-shadowy` (`lib/senses-party`).

Each run brings the world to the shape a step needs: the step that wants the
`senses` document absent removes it from the registry's WORLD layer through the
Ruledata Browser (Settings tab → Game Settings → Extras → Ruledata Browser) and
the step that wants it present imports it.

**Steps and what proves each.**

1. **Nothing imported.** With the `senses` document absent, open
   `lib/senses-shadowy`'s sheet, Stats tab. *Observable:* the Shadowy vision row
   shows no figure, its text blank; the rail's light cell names the sense and
   shows no radius. On the Formation tab the member's dark-sight chip shows its
   icon with no number. Its token's `sight.range` is 0.
2. **A night-eyed creature, nothing imported.** Open `lib/senses-night`'s sheet.
   *Observable:* no multiplied reach shows, and its token's `sight.range` is 0
   with the torch lit. A monster carrying Lightless Vision with no recorded
   range (`lib/senses-lightless`) reads the same on its Stats tab: the Lightless
   vision row shows no figure, and its token's `sight.range`
   is 0.
3. **Import.** Run `acksExtras.importer.cookbookImportTables(["senses"])` (or the
   Rules tables dialog, ticking the Senses document) with RR and MM connected.
   *Observable:* the Stats vision row now shows the radius with a tooltip naming
   the RR page; the rail cell, the Formation chip and the token's `sight.range`
   carry the same figure; `lib/senses-lightless` now reads the default reach in
   the Lightless vision row and on its token; `lib/senses-night`'s token reads the multiple of the
   torch's bright radius, and its tooltip names the MM page.
4. **A Judge's figure wins.** In the Ruledata Browser export the `senses`
   document, change `shadowyReach` and drop it back. *Observable:* the row and
   the token read the Judge's figure, and the tooltip says it is the Judge's
   rather than naming a page. Remove the override: the imported figure returns.
5. **Deafen it.** Apply the Deafened condition to `lib/senses-shadowy` with the
   figure imported. *Observable:* the radius reads 0 and the row says the sense
   is off, as before.

**Teardown.** The override of step 4 is removed in the step; the import of step 3
stays as the world's `senses` document.

## The cast seam claims a cast

Covers `patches/spell-use.mjs`, the wrapper on `Item#_useSpell`. Offline mocks
cannot show libWrapper taking the method on the installed system, so this
recipe is the by-hand pass that does. The seats are a GM and, for step 9, a
Player. `tools/test-lib.mjs` runs steps 1 to 8's claimant behaviour against a
stand-in class and a stand-in libWrapper (the system's cast with no claimant, a
declining and a throwing `claims`, a claimant that never spends, spends twice or
throws, a spend after `cast` returned, and the claimants' order).
`tools/live/magic-cast-summon.mjs` walks the real path on both seats: its boot
recorder reads that `init`, `setup` and `ready` recorded no `no Item#_useSpell
to wrap` warning and no error naming `spell-use`; the Magic tab's cast button
reaches the summoning claimant through the wrapper; and its last section is
step 8 under the installed libWrapper.

**Fixtures, kept and found by marker.**
- `lib/cast-seam-caster`, a character with `system.spells.enabled` true (the
  Magic tab shows for a caster only) holding one spell, `lib/cast-seam-spell`
  (type `spell`, `system.lvl` 1). `lib/cast-seam-caster-player` and
  `lib/cast-seam-spell-player` are the same with the Player seat as owner.
  `lib/cast-seam-world-spell` is a world item of type `spell`, for step 1's
  reach check. Each step resets `system.cast` to 0 before it reads a count.

**Drive mechanics.**
- Step 1's "no warning" proof needs a recorder that exists before `init`. The
  capture driver exposes no CDP session, so `magic-cast-summon` opens a second DevTools
  connection to the GM seat's page (`Cdp`, from the driver's exports, over the
  browser's websocket from `/json/version`), attaches to the `/game` target,
  registers `Page.addScriptToEvaluateOnNewDocument` and calls `Page.reload`.
  The recorder wraps `console.warn` and `console.error` before Foundry's
  scripts run and records whether `Hooks` existed yet, which proves it was
  first. A page flag set before the reload tells the post-reload `game.ready`
  from the old page's.
- A cast's two effects arrive at different times: the count when the server
  answers, the card when the card's template has loaded (the first cast of a
  session is the slow one). Wait on the count and then the card, and a beat more
  for a second one; where none is expected, wait a fixed 2.5 s.
- A card is the run's when it speaks as one of the two casters
  (`message.speaker.actor`) and was made inside the run's own time window;
  track each by id and remove them with `sweepTracked({only})`.

**Steps and what proves each.**

1. **No claimant.** `await spell._useSpell()` from the console, with no claimant
   registered. *Observable:* `spell.system.cast` rises by one and a chat card
   posts; `acksExtras.lib.spellUse` exists; no error from `init`, `setup` or
   `ready` names `spell-use`, and the console holds no `no Item#_useSpell to
   wrap` warning (that warning would mean the system's Item class was not final
   at `init`). A claimant that claims only one document takes the cast of an
   embedded spell, of the world item and of `game.items.contents[0]`, each an
   instance of `CONFIG.Item.documentClass`.
2. **A claimant that declines.** Register
   `acksExtras.lib.spellUse.addClaimant({key: "probe", claims: () => false, cast: async () => { throw new Error("must not run"); }})`
   and repeat step 1. *Observable:* the count rises by one, as in step 1.
3. **A claimant that takes the cast and never spends.** Replace it with
   `claims: (item) => item.id === spell.id` and
   `cast: async () => { window.__cast = true; }`. Click the cast button on the
   spell's row in the character sheet's Magic tab, as a user does. *Observable:* `window.__cast` is
   true, the count is unchanged and no card posts.
4. **The same claimant spends, twice.** Replace `cast` with
   `async (item, options, spend) => { await spend(); await spend(); }` and repeat
   step 3's click. *Observable:* the count rises by exactly one and one card
   posts.
5. **`use()` does not wait.** Replace `cast` with
   `async (item, options, spend) => { await new Promise((r) => setTimeout(r, 2000)); await spend(); }`.
   Time `await spell.use()`, then time `await spell._useSpell()`, reading the
   count after each. *Observable:* `use()` resolves at once with the count
   unchanged, and the count rises by one about two seconds later;
   `_useSpell()` resolves only after about two seconds, with the count up by
   one more.
6. **A throwing cast spends nothing.** Replace `cast` with
   `async () => { throw new Error("probe"); }`. *Observable:* the count is
   unchanged and the console logs one `spell-use claimant "probe" threw in cast;
   nothing was spent`.
7. **Remove it.** `acksExtras.lib.spellUse.removeClaimant("probe")` returns
   true, and `await spell._useSpell()` is core's again: the count rises by one.
8. **A spend after `cast` returned.** Register a claimant whose `cast` is
   `async (item, options, spend) => { setTimeout(() => { window.__late = spend(); }, 300); }`
   and press the cast button. *Observable:* after a second, the count is
   unchanged and no card posted, `await window.__late` is false, the console
   holds one `called spend after its cast returned; the cast was not counted`
   from `spell-use`, no uncaught error reached the window, and Foundry raised no
   "Error detected in module" notice. Without the guard libWrapper throws
   `LibWrapperInvalidWrapperChainError` into the timer's callback. Section 6 of
   `tools/live/magic-cast-summon.mjs` runs this step on the GM seat, once with
   the spend's answer read and once with it left bare.
9. **A Player seat.** As the Player, with no claimant, press the cast button on
   `lib/cast-seam-spell-player` after the GM resets its count. *Observable:*
   the count rises by exactly one and one card posts, with no console error on
   the Player's seat.

**Teardown.** Remove the claimant (step 7) and delete `window.__cast` and
`window.__late`. The fixtures stay; the cards the run made are swept by id.

## Teardown

Delete every fixture actor and the items the storage and money steps created.
Delete the lined compendium with `deleteCompendium()` and confirm
`libraryItems()` returns to its pre-fixture count.
Confirm `storedItems(location)` is empty before the location goes. The
initiative step also leaves a combat, a scene with tokens, and the chat messages
both settings produced — delete all three, and issue the scene delete WITHOUT
awaiting it (awaiting a viewed scene's deletion hangs the headless driver).

The sidebar step leaves a throwaway compendium and its folder: delete the pack
with `deleteCompendium()`, then run the restore once more to sweep the shelf.
The pre-restore shape you built is undone by the restore itself — that is the
step, not the cleanup.

## A rider's body weight is imported, and absent it shows no figure

Covers `capacity.mjs` (`riderBody6`, `borneBy6`, `load6`, `riderBodyTip`), the `capacity` recipe, the monster sheet's carried figure and rider line, the character sheet's mount line, the Formation tab's conveyance offers and a land vehicle's hold. The offline proof is `tools/test-capacity.mjs` and `tools/test-conveyance.mjs` (run directly); this walks what a mock cannot reach. **Unwalked.** RR connected to the importer.

**Fixtures, kept and found by marker.**
- The monster `lib/rider-mount`: a mountable animal with a Normal Load stated in Classification and a small capacity, and a linked token.
- The character `lib/rider-body`, owned by a seat, with a one-stone item, riding `lib/rider-mount` (Mount rule on the sheet's Equipment tab, or `mountActor`).
- A land vehicle `lib/rider-wagon` with a stated capacity and a speed tier, and a formation (`lib/rider-party`) holding the character.

Each run brings the world to the shape a step needs: the step that wants the `capacity` document absent removes it from the registry's WORLD layer through the Ruledata Browser (Settings tab → Game Settings → Extras → Ruledata Browser), and the step that wants it present imports it.

**Steps and what proves each.**

1. **Nothing imported.** With the `capacity` document absent, open `lib/rider-mount`'s sheet, Inventory tab. *Observable:* the carried figure is blank, the load bar and its state line are blank, the rider's line reads the rider's name with no figure and hovering it gives the page reference alone; the console holds no error. On `lib/rider-body`'s Equipment tab the Mount rule's line leaves its load blank and hovers the same page reference.
2. **Offers stand.** Open the Formation tab of `lib/rider-party`. *Observable:* `lib/rider-mount` is offered to the character although its capacity is small, `lib/rider-wagon` is offered with no pace, and nothing refuses either. Seat the character on the wagon: the vehicle sheet's passenger row shows no weight, and the hold's bar counts nothing for them.
3. **Import.** Run `acksExtras.importer.cookbookImportTables(["capacity"])` (or the Rules tables dialog, ticking the Capacity document) with RR connected. *Observable:* the monster sheet's carried figure and bar return, the rider's line shows the body and gear in stone, and its tooltip names the RR page; the mount line on the character sheet shows the same load; the small-capacity mount is refused for the character, and the wagon is offered with a pace priced with them aboard.
4. **A Judge's figure wins.** In the Ruledata Browser export the `capacity` document, change `riderBody` and drop it back. *Observable:* the figures follow it and the tooltip says it is the Judge's rather than naming a page. Remove the override: the imported figure returns.
5. **A stated body stands alone.** Give the rider a stated body weight in its flags with the document absent. *Observable:* its figures are shown with no tooltip about a page.

**Teardown.** The override of step 4 is removed in the step; the import of step 3 stays as the world's `capacity` document.

## A light-gated penalty on the attack throw

Covers `lightLevelAt`/`lightLevelOf`, the `light` roll gate and
`roll-gates.mjs`. Every figure is invented. Drive the attack through the
system's own attack dialog (`actor.makeAttackThrow` with the dialog shown), and
read the modifier rows off the dialog's preview and the posted card.

**Fixtures, kept and found by marker.**
- The scene `lib/light-gate-scene`: square grid, 5 ft, global light on with its
  default darkness range, never activated for players.
- The character `lib/light-gate-roller` with a weapon and a linked token
  `lib/light-gate-token` on that scene, and an ability item
  `lib/light-gate-ability` whose `extras.effects` holds one `modifier` row:
  target `attackThrow`, value `-3`, gate `{kind: "light", light: "daylight"}`.

Each run brings the scene to shape at its start: darkness 0, global light on,
no indoors Region, and no magic light on the roller.

1. **Daylight.** Attack from the token. *Observable:* the dialog lists
   `<ability> · Daylight` at -3 and the card's throw carries it.
2. **Night.** Set the scene's darkness to 1. *Observable:* the same attack
   lists no such row; `lightLevelOf(token)` reads `dark` or the band a light
   gives.
3. **A magic daylight radius.** Still at darkness 1, give the roller a magic
   light effect with daylight 10. *Observable:* the row returns, and
   `lightLevelOf(token)` reads level `daylight`, by `light`, with a `source` of
   kind `token`. Shutter it: the row goes.
4. **Indoors.** Darkness 0, magic light deleted, and a Region flagged
   `cookbook.indoors` covering the token. *Observable:* no row; delete the
   Region and it returns.
5. **The editor.** Open the ability's row in the effect row editor as the GM:
   "Only at light level" reads Daylight; set it blank and save. *Observable:*
   the row's `gate` is gone and the attack lists no row; set Daylight again.
6. **A monster.** Import an MM entry that prints a daylight penalty (fresh
   import). *Observable:* the monster carries one ability item with the
   page's figure on an `attackThrow` row gated on daylight, and an attack from
   its token in daylight lists the row with the page reference in its label.

Teardown: put darkness back to 0, delete the Region and any effect the run
made, by the ledger; the fixtures stay.

## The attack dialog reads the side from the map

Covers `facing.mjs`, `attack-side.mjs` and the `attackSide` setting. Drive the
attack from a Player seat that owns the attacker, through the system's own
attack dialog (the attack roll on the character sheet's weapon), with the
target selected on the canvas. Read the Direction row and the line under it
off the dialog, and the card's direction label off the posted message.

**Fixtures, kept and found by marker** (`api.fixture`):
- The character `lib/f2-side-attacker` with a melee weapon (two attack kinds if
  one is at hand, for step 3), owned by the Player seat, and a linked token on
  the scene below.
- The monster `lib/f2-side-target` with a linked token on the scene.
- The scene `lib/f2-side-square`: square grid, 5 ft; and `lib/f2-side-hex`: a
  hex grid with a token of each fixture.

Each run brings the tokens to shape at its start: the target on a cell with
rotation 180 (facing north), the attacker on the cell south of it, no
condition on the target, the setting on. Rotate the target through
`tokenDoc.update({rotation: n}, {animate: false})`.

1. **Preselection.** Select the target, open the attack. *Observable:* Flank /
   Rear is checked, the line reads "Rear, read from the map", and the
   preview's target figure moves with the direction row's modifier, as it does
   when the radio is checked by hand.
2. **Front by hand survives an attack-type change, and the line redraws.**
   Check Front. If the weapon offers a second attack kind, switch it. *Observable:*
   Front is still checked, the line is still there and reads one time only
   (`document.querySelectorAll(".acks-extras-attack-side").length === 1`), and
   the preview follows Front.
3. **The posted card.** Check Flank / Rear and roll. *Observable:* the card
   names the direction label of Flank / Rear and the throw carries its modifier.
4. **The map decides.** Close the dialog, put the attacker on the target's
   front cell and reopen. *Observable:* Front is checked and the line reads
   "Front, read from the map". Put the attacker beside the target and reopen:
   the line reads "Flank, read from the map" and Flank / Rear is checked. Hover
   the line: the tooltip gives the facing, the rotation in degrees, the side and
   the page references, with no token name.
5. **A vulnerable target.** Put the Prone status on the target, with the
   conditions' vulnerable figure imported. Attack from behind. *Observable:*
   Front stays checked, the line reads "Rear, read from the map; not
   preselected: target vulnerable", and the tooltip names RR App. B. With the
   figure not imported the preselection returns.
6. **A hex scene.** Repeat on `lib/f2-side-hex`. *Observable:* nothing is
   preselected and the line reads "Side not read on a hex grid".
7. **The setting.** Turn "Read the attack's side from the map" off (Settings tab
   → Game Settings → ACKS II — Extras). *Observable:* no line, nothing
   preselected. A dialog skipped with the system's skip key is not read either:
   the card is a front attack.
8. **The dispatch reaches core.** Step 1's preview move is the proof that
   core's form change handling ran for the `change` the render hook dispatched;
   a checked radio with an unmoved preview means it did not.

Teardown: put the setting back on and the tokens back to their rotation and
cells; delete any message the run posted, by the ledger. The fixtures stay.

## Daylight from a placed light

Covers the Daylight radius field `ambient-daylight.mjs` adds to core's Light
Source configuration window, the flag it writes, and the `source` that
`lightLevelAt` names. The injected control cannot be seen offline: core's
render and submit are the subject. Every figure is invented.

**Fixtures, kept and found by marker.**
- The scene `formation/daylight-ambient`: square grid, 5 ft, darkness 1, global
  light off, never activated for players, holding one ambient light the marker
  `formation/daylight-ambient` names (`flags.world.fixture` on the light):
  bright and dim radii typed by hand, Daylight radius blank, no activation
  range.

Each run brings the scene to shape at its start: darkness 1, the light
visible and not a darkness source, its Daylight radius blank.

1. **The field is there.** As the GM, open Scene controls → Lighting Controls,
   double-click the light, Basic Configuration tab. *Observable:* a Daylight
   radius field stands directly after the group holding core's two radii, with
   the scene's unit beside its label and a tooltip carrying the page reference;
   the field is blank.
2. **Set it.** Type a radius that reaches a point of the scene past core's
   bright radius, and press Update Ambient Light. *Observable:* the light's
   `flags["acks-extras"].daylight` holds the number; core's `config.bright`
   and `config.dim` are as typed before. `lightLevelAt(scene, point)` at a point
   inside the radius reads level `daylight`, by `light`, with `source.kind`
   `ambient`; a point past it but inside core's bright radius reads `bright`.
3. **It survives a re-render and a reopen.** Type a value without saving, then
   press Reset Advanced Options on the Advanced Options tab (a full render),
   and switch back to Basic Configuration. *Observable:* the field is still
   there and still holds the unsaved value. Close the window and reopen it: the
   saved value is in the field.
4. **Clear it.** Empty the field and save. *Observable:* the flag is blank or
   null, `lightLevelAt` at the same point falls back to `bright`, and
   `source.kind` is still `ambient`.
5. **A hidden light and an activation range.** Set the radius again, hide the
   light, read the point: the reading falls to whatever else reaches, or
   `dark`. Show it; give it an activation range that excludes darkness 1 and
   read again: the same. *Observable:* in neither case does the reading name the
   light.
6. **A new light.** Place a new light with the lighting tool, then open its
   configuration. Core 14 creates a placed light on the drop and opens no
   configuration for a light not yet created ("Document creation from
   AmbientLightConfig is not supported"), so a radius cannot be typed before
   the light exists. *Observable:* the field is there and blank, and a radius
   saved from it lands on the flag with bright and dim as typed.

Teardown: restore the fixture's shape from the run's start; delete any light
the run created, by the ledger. The fixtures stay.

## A weapon or armour is a stack (unwalked but for a delivery)

A delivery of weapons that folds into a resting row, and one that arrives as
one row, are walked in `tools/live/equipment-weapon-stacks.mjs`
([../equipment/TESTING.md](../equipment/TESTING.md), "Equipping a stack of
weapons"). The count controls of steps 3 and 6 are walked on both seats in
[../equipment/TESTING.md](../equipment/TESTING.md), "The item sheet", steps 18
to 25. The rest of the steps below are unwalked.

### Fixtures

- **Kept, `lib/weapon-stack-holder`**: a `character` actor and a `location` actor, found by marker. Each step asserts its shape at its start: the character holds one resting sword row of 3 and one of armour holding 2, and the location holds none.

### Steps

1. Drop a bundle naming three swords onto the character sheet. *Observable:* one new row holding 3, as core's own drop makes it, and no three single rows.
2. Buy three swords through a market. *Observable:* one row holding 3 or, when the actor already holds a resting row of that sword, the existing row rising by 3.
3. Open the character sheet equipment tab and the location's storage tab on the sword rows. *Observable:* the resting row of 3 and the resting armour row of 2 are offered the divide, take-how-many and sale count controls, and a drawn row is offered none; the row's weight and value read for the whole count.
4. Stash the stack at the location and retrieve it. *Observable:* it moves whole and merges into a resting row of the same thing; a row holding a variation moves whole and never merges.
5. Import the same character PDF twice. *Observable:* the second import finds the rows and adds no row; the count stays what the PDF states.
6. Open a sword row's item sheet. *Observable:* its Details tab opens with a Quantity field holding the whole row's count, a whole number from 0, and the title band shows the same count above one; the pencil locks the field. Walked in [../equipment/TESTING.md](../equipment/TESTING.md), "The item sheet", step 18.
7. Buy three swords that carry an Active Effect of their own, or drop a bundle naming them. *Observable:* three rows of one each, none folded into another or into a row already held; each equips alone.
8. Teardown. The run's tracked documents are swept by ledger; the kept fixtures are restored to the shape above.

## A delayed-damage record whose fight ends before it is due

The model is [MODEL.md](MODEL.md), "The world clock, the second clock of that
record". Walked on the primary GM seat; a player seat sees only the card.

### Fixtures

- **Kept, `lib/delayed-damage-bearer`**: a `character` actor with hit points
  above the figure read in step 1, found by marker. Each step asserts its shape
  at its start: no effect carrying `flags["acks-extras"].delayedDamage`, and the
  hit points it opens with, written down.
- A disposable scene with a token of that actor, and a disposable combat of it,
  made with `active: true`: lib's turn edges fire only for an active combat, and
  only on the primary GM seat, so `await primaryGMSettled()` (lib's `util.mjs`)
  comes before the first turn. Both are made through `api.create` and swept by
  ledger.

### Steps

1. Read `roundSeconds()` (`time-unit.mjs`); note it for steps 2 to 5. Create the
   effect by hand on the actor
   (`actor.createEmbeddedDocuments("ActiveEffect", [data])`, the uuid tracked)
   with the flag `{combatId, combatantId, edge: "start", count: 3, seen: 0,
   amount, source, cite}`, the ids those of the combat and the token's
   combatant. The helper `delayedDamageEffectData` is not on the lib api, so a
   scripted check writes the flag shape of the API page itself. *Observable:*
   the flag reads back whole.
2. Start the combat and advance one turn so the record counts once, then delete
   the combat (`combat.delete()`). *Observable:* the effect's flag is now
   `{dueAt, amount, formula, source, cite}` with no `combatId`, `combatantId`,
   `edge`, `count` or `seen`, and `dueAt` equals the clock's reading at the
   deletion plus two rounds of `roundSeconds()`, rounded up. The hit points are
   unchanged and no card is posted.
3. Advance the world clock to one second before `dueAt`
   (`game.time.advance(<seconds>)` on the GM seat). *Observable:* the effect is
   still there, the hit points unchanged.
4. Advance one more second. *Observable:* the effect is deleted, the hit points
   fall by the amount, one card posts naming the source, the page and the
   amount, and advancing again lands nothing.
5. Repeat steps 1 and 2 with the combat's scene deleted in place of the combat
   (core deletes the combat with it), then step 4. *Observable:* the record
   moved and lands though the token and combatant are gone, since it lives on the
   actor.
6. Teardown. `api.sweepTracked()` for the scene, token, combat and effects;
   quote its result. Restore the kept fixture's hit points.

## A timed record on a combatant counts its subject's turns

The model is [MODEL.md](MODEL.md), "The world clock" and "The aura reach and the
item carrier". A save card's timed condition or immunity window, written on a
subject in a started fight, carries `flags["acks-extras"].itemRun.dueAt` and
lib's turn-life beside it, and whichever end comes first deletes it. Walked on
the primary GM seat alone; nothing here needs a player seat. Offline:
`tools/test-item-run.mjs`.

### Fixtures

- **Kept**: the scene `lib/clock-lasts-scene`; two `monster` actors,
  `lib/clock-lasts-subject` and `lib/clock-lasts-other`; and an unlinked token
  of each on that scene, `lib/clock-lasts-subject-token` and
  `lib/clock-lasts-other-token`. All are built with `api.fixture` when nothing
  carries the marker. The subject is unlinked on purpose, so the record lives on
  a synthetic actor's delta.
- **The run's own**: a combat of the two tokens, the subject at initiative 20
  and the other at 10, made in page context and `api.track`ed, plus the records
  each step writes, each `api.track`ed by uuid.

### Drive mechanics

- A combatant is found by its `tokenId` once the batch create resolves. The
  array the create returns is not in the order the data was given.
- Start the fight the way the system's Begin ends: its `startCombat()` only
  opens the surprise dialog, whose confirm rolls everyone and sets round 1,
  turn 0. With the initiatives set at create, set the `acks` flag `initDone`,
  then `combat.update({round: 1, turn: 0})`. A `nextTurn()` at round 0 is the
  other way in: it opens round 1 with no current combatant, and the next
  `nextTurn()` puts turn 0 on the tracker (step 5 walks it).
- The system resets every initiative as a round opens (its
  `initiativePersistence` setting, `reset` by default: read it, never set it),
  and lib begins the round's first turn only once all have rolled. After each
  step that opens a round, play the system's roll: set the initiatives, then
  `combat.update({turn: 0})`, which its roll writes 200 ms after the values.
  Without the turn write, core keeps the combatant current at turn 0 before
  the roll, wherever it now sorts, and the round's first combatant in the new
  order never has a turn.
- The record is written as the press writes it, with the lib api:
  `acksExtras.lib.itemRun.logic.immunityRecordData({..., dueAt, turnLife})`
  with `turnLife` from `logic.fightTurnLife({dueAt, now, roundSeconds,
  combatId, combatantId})`. `roundSeconds` is
  `acksExtras.lib.timeUnit.roundSeconds()`. A `flags.world` key of the run's
  own lets a hook on `updateActiveEffect` count the writes on that record alone.

### Steps

0. Before the combat exists, write a record five rounds long with `dueAt`
   alone. Start the fight. *Observable:* at the subject's first turn it reads
   a turn-life of `count` 5 and `seen` 0 naming this combat and the subject's
   combatant, with `dueAt` unchanged.
1. On the subject's turn, write a record two rounds long. *Observable:* it reads
   back `itemRun.dueAt` = now + 2 rounds, and a turn-life of `count` 2 naming
   this combat and the subject's combatant. The combatant's `sceneId` equals the
   token's `parent.id`, and its `tokenId` equals the token's id, which are the
   two fields the press resolves the fight by.
2. Step four turns. *Observable:*
   - the other combatant's turns write nothing on the record;
   - the subject's first turn writes one update, `seen` 1, and the record
     stands;
   - at the start of the subject's second turn the record is gone;
   - `game.time.worldTime` has not moved, since a plain fight never advances it.
3. Back on the subject's turn, write three records:
   - one ten rounds long;
   - one whose turn-life already reads `count` 2 and `seen` 2;
   - one whose turn-life names another combat id.
   
   Step to the subject's next turn: the first reads `seen` 1. Then delete the
   combat. *Observable:*
   - the first reads `dueAt` = the clock at the deletion + 9 rounds, rounded
     up, with no turn-life;
   - the second is gone, since no turns were left and it was due at once;
   - the third is unchanged.
4. A condition with no clock end. On the subject's turn, write a record as a
   failed save with no `lasts` writes it: `conditionRecordData({statusData,
   ...ids, life: {turnLife: {combatId, combatantId, edge: "start", count: 1}}})`,
   which carries the turn-life and no `dueAt`. Delete the combat before the
   subject's next turn. *Observable:* the record reads `itemRun.dueAt` = the
   clock at the deletion + one round, rounded up, with no turn-life, and is
   gone once `game.time.advance` passes that moment.
5. Next at round 0. On a second combat of the same tokens left at round 0, press
   the tracker's Next (`combat.nextTurn()`), not Begin. *Observable:* round 1 with
   `combat.turn` null and no `turnBegan`; the next Next puts turn 0 current and
   fires `acksExtras.turnBegan` once for that combatant, lifting a start record
   written for its first turn (count 1) at that moment.
6. Teardown. `api.sweepTracked({only})` over the run's combat and records (a
   bare `sweepTracked()` also takes the fixtures built this run); the
   deleted combat and the lifted records read as `missing`. Quote the result.
   The fixtures stay.

A party fight, where formation advances the clock each round, ends a record on
whichever clock comes first. This recipe does not walk it.

## A group inside a group

The model is [GROUPS.md](GROUPS.md), "A group inside a group" and "A count read
now". Walked on the primary GM seat, which acts on a group token's combat.
`tools/live/lib-nested-groups.mjs` walks steps 1 to 7 and a stack's printed hit points on a kept monster `lib/nested-group-monster`, and step 8 on disposables of its own; a combatant is made through the combat, so the HUD button itself is by hand.

### Fixtures

- **Kept, `lib/nested-group-outer`**: an actor of type `acks-extras.group` holding
  one stack of two bodies over any world monster (add it with
  `acksExtras.lib.groups.addStack(outer, monster, {count: 2})`). A group's token is
  linked from its creation. Found by marker.
- **Kept, `lib/nested-group-inner`**: an `acks-extras.group` actor holding one stack
  of three bodies (`addStack(inner, monster, {count: 3})`), with its parent set to the
  outer one through the API. Both are built with
  `api.fixture(marker, "Actor", {name, type: "acks-extras.group"})`; the nesting is written after it, by
  `acksExtras.lib.groups.setParentGroup(inner, outer.uuid)`. Each step asserts its
  shape at its start: the inner's `system.unit.parentGroupUuid` is the outer's uuid,
  the stacks hold their full counts, and no token of either stands on the scene.
- A disposable scene, the outer group's token on it, and a disposable combat, made
  through `api.create` and swept by ledger. A labelled stack needs no fixture of its
  own: step 6 adds one to the outer and removes it.

### Steps

1. Read `acksExtras.lib.groups.bodyCount(outer)`. *Observable:* 5, the outer's two and
   the inner's three. `acksExtras.lib.groups.bodyCount(inner)` is 3.
2. Add a roster row for each group to a location's roster
   (`acksExtras.lib.places.addOccupant`) and open the location's sheet. *Observable:*
   the outer's row reads ×5 and the inner's ×3, and the Occupants tab's total is 5,
   since the outer's count holds the inner's bodies.
3. Add the outer group's token to the combat from the combat tracker's HUD.
   *Observable:* five body tokens on the scene, the outer's two flagged with the
   outer's uuid and the inner's three with the inner's
   (`token.getFlag("acks-extras", "group")`), five combatants and none for either
   group, the outer's token hidden.
4. Add the outer's token to the same combat again. *Observable:* every body token
   leaves, the combatants of the bodies go, the outer's token is back and the roster
   of each group holds its bodies resting.
5. Add it once more and delete the combat. *Observable:* every body token is gone,
   each group's records are back in its own stacks and the token is visible.
6. Write a count of 0 on the inner's only stack and read the location's sheet and
   a faction's members tab holding the same two rows. *Observable:* the inner's
   row reads ×0, the outer's ×2 and each total is 2; an emptied group still stands
   on both rosters and counts as no body. Then add a labelled stack
   (`acksExtras.lib.groups.addLabelledStack(outer, {label: "Test creature", count: 2})`)
   and add the outer's token to a combat again. *Observable:* the outer's own bodies
   deploy, one whisper to the Judges names the label and says it has no creature
   behind it, and no token stands for the labelled stack.
7. Refusal: `await acksExtras.lib.groups.setParentGroup(outer, inner.uuid)`.
   *Observable:* `{ok: false, reason: "cycle"}` and the outer's parent is unchanged.
8. A size a hand gave a body (the walk carries it; the model is GROUPS.md, "A size a
   hand gave a body"). Disposable and tracked: a group over one stack of two
   bodies over a monster of its own, a second scene, and every token a send-out makes
   (`api.track` each uuid the deploy returns; the gather deletes them, so the sweep
   reports them as not found). Read a body's size from `token._source`, never the
   prepared document: a resize that animates reads its start. Resize with
   `token.update({width, height}, {animate: false})`, gather with
   `acksExtras.lib.groups.recall(group, {scene})`, send out with
   `acksExtras.lib.groups.deploy(group, scene, {stackKey, count: 2})`, and find a body
   again by the record key its token carries (`flags["acks-extras"].member`), since
   core returns tokens in no order. The kept fixtures' flags and prototypes are never
   touched.
   - *Without auto-size* (the walk's own scene, which carries no auto-size flag):
     deploy both bodies, resize body A to 2 by 1 with a texture scale of 1.5, gather.
     *Observable:* A's record holds `tokenSize` 2, 1, 1.5, 1.5 and B's holds nothing.
     Send both out. *Observable:* A reads 2 by 1, scale 1.5, with
     `flags["acks-extras"].footprintLock` true; B reads its prototype's size with no
     lock and a `sizeStamp` equal to that size.
   - *With auto-size, once*: a second scene with `flags["acks-extras"].battlemap.autoScale`
     true and a grid distance of 5 ft, and a monster whose actor carries
     `flags["acks-extras"].footprint` `{w: 10, h: 10}` over a 1 by 1 prototype, so the
     sizer needs no import. Deploy both bodies. *Observable:* both read 2 by 2 with a
     `sizeStamp` of 2 by 2; anything else means auto-size was not live, and the rest of
     the leg is skipped. Resize A to 3 by 3, gather, send both out. *Observable:* A
     reads 3 by 3 with the lock. *Observable:* B, never touched, reads 2 by 2 with no
     lock and no remembered size on its record; this is the case that tells the lock
     from a scene that happens not to resize.
9. Teardown. `api.sweepTracked()` for the scene, token and combat; quote its result.
   Set the inner's count back to 3, take the labelled stack off the outer and clear
   the roster rows.

## A warband's token in a combat

The model is [GROUPS.md](GROUPS.md), "In a fight" and "Initiative groups". Walked on the
primary GM seat, which acts on a group token's combat. The grouping is the system's
`combat.manageGroup`, so the observable is the system's own stored list, read in page
context as `game.combat.flags.acks.groups` (an array of `{initiative, initiativeBonus,
tokens}`), and the tracker's group mark beside each name.

### Fixtures

- **Kept, `lib/combat-monster-a` and `lib/combat-monster-b`**: two world monsters
  whose initiative modifiers differ (`system.initiative.value`, read from the system's
  own field), so that a bonus taken from the wrong gang shows as a different number.
  Found by marker.
- **Kept, `lib/combat-gang-a`**: an `acks-extras.group` actor holding one stack of three
  bodies over monster A (`acksExtras.lib.groups.addStack(gang, monsterA, {count: 3})`).
- **Kept, `lib/combat-gang-b`**: the same over monster B.
- **Kept, `lib/combat-warband`**: an `acks-extras.group` actor holding one stack of one
  body over monster A, both gangs nested in it
  (`acksExtras.lib.groups.setParentGroup(gang, warband.uuid)`). Built with
  `api.fixture(marker, "Actor", {name, type: "acks-extras.group"})`. Each step asserts
  its shape at its start: each gang's `system.unit.parentGroupUuid` is the warband's uuid,
  the stacks hold their full counts, no token of any of them stands on the scene, and a
  stale combat of the run's own is gone.
- A disposable scene, a token on it for the warband and one for each gang (linked, from
  the group's creation), and a disposable combat, made through `api.create` and swept by
  ledger.

### Steps

1. Add the warband's token to the combat (`combat.createEmbeddedDocuments("Combatant",
   [{tokenId, actorId, sceneId}])`, or the tracker's HUD button). *Observable:* seven body
   tokens (the warband's one, each gang's three), seven combatants and none for any group,
   the warband's token hidden. `game.combat.flags.acks.groups` holds exactly two groups,
   one with the three tokens of gang A and one with gang B's three. The warband's single
   body is in neither, and the tracker shows no group mark beside it.
2. Check each group's modifier. *Observable:* a group's `initiativeBonus`
   is the lowest `system.initiative.value` among its own tokens' actors, for every stored
   group; the two monsters' values differ, so a gang holding the other gang's lowest value
   is the system's second call overwriting the first's, which `patches/group-initiative.mjs`
   corrects. A bonus that is wrong here means the patch caught nothing: it is not
   installed, or the system moved its write behind an `await`. Where a gang is missing
   from the list and the other is present, lib's wait ended at its limit, which leaves a
   console warning naming the gang. Where a group holds tokens of the wrong gang,
   lib's partition is at fault. A group holding token ids that no longer exist is the
   stale group of an earlier gather (step 6 makes one) that no group call has pruned yet,
   not a fault; a list written by a group call holds none.
3. Roll all initiative (the tracker's Roll All). *Observable:* each gang rolls once:
   one roll for the gang, every one of its three combatants showing the same initiative,
   and the warband's lone body rolls its own. The initiative card prints one row for
   each group.
4. **First observation: does a group roll again each round?** Advance to round 2 and
   roll all again. *Observable, to record:* whether each gang's combatants show a new
   initiative and whether the stored group's `initiative` changed. The system's roll
   reuses a stored group `initiative` above zero and nothing in its roll clears it, so
   the expected reading is that the gang keeps its first roll; this walk says whether it
   does, and the answer goes to the plan's owner.
5. A gang already in the fight. Delete the combat and its leavings by ledger, make a new
   combat and add gang A's own token to it. *Observable:* three bodies out and combatants,
   one stored group, gang A's token hidden. Roll gang A alone
   (`combat.rollInitiative([anyOfItsCombatantIds])`) and read the group's `initiative`.
   Add the warband's token.
   *Observable:* four more bodies come out, gang B is grouped, gang A's stored group has
   the same three tokens and the `initiative` it rolled (a call would have reset it to
   -1), and no combatant stands for gang A's token or the warband's.
6. A gang as one row. Repeat step 5 up to gang A's token, then add it again so the bodies
   gather and it stands as one row, then add the warband's token. *Observable:* gang A's
   row is gone from the tracker, its token is hidden and flagged to the combat, its three
   bodies fight, and its group is stored with them. Read the list before the warband's
   token is added: it still holds the group the gather left, with the ids of bodies that
   no longer exist, and no live token. Gang B's group call, made when the warband joins,
   drops it (`patches/group-initiative.mjs` prunes each write of the list), so after the
   join the list holds gang A's and gang B's groups and no group of dead ids.
7. Regroup with the system's control. Select two bodies of different gangs on the map
   and press the tracker's group control. *Observable:* the system's own notice, a group
   of those two, and each of the two gangs' groups loses the body taken from it (a group
   left with one body is dropped by the system's rule). Lib makes no call; the Judge's
   regroup stands.
8. Two awaited calls back to back. In a new combat add the warband's token, then take
   two bodies of gang A and make `await combat.manageGroup(tokens)`, then two bodies of
   gang B and make `await combat.manageGroup(tokens)`, each as soon as the one before
   resolves. *Observable:* each call returns a thenable, the stored list holds the first
   group as soon as the first await returns and both groups after the second, and each of
   the two new groups' `initiativeBonus` is its own gang's lowest value. A call that
   returns nothing, or a list that lacks the first group, is the system's unawaited write
   showing through.
9. A group of one. Add a group actor holding one body to a combat. *Observable:* the body
   comes out, and `game.combat.flags.acks?.groups` is unset or empty: no call was made
   (the system keeps other flags of its own beside it).
10. End the combat. *Observable:* every body is recalled into its own gang, every token is
   visible and unflagged.
11. Teardown. `api.sweepTracked()` for the scene, tokens and combat; quote its result.
    Put each kept group's counts back.

## The organisation chart through the API

The model is [ORGANISATION.md](ORGANISATION.md). No sheet draws the chart yet, so
every step is a page-context call on `acksExtras.lib.org` and the observable is the
stored rows or the call's answer. Walked on the primary GM seat; step 10 also
wants a player seat.
`tools/live/lib-org-chart.mjs` walks steps 1 to 9 and step 10's headcount, on a kept monster `lib/org-monster`, and the service tree on `henchmen/service-employer`, `-hench-a`, `-hench-b`, `-unit` and `-officer`; step 10's player-seat standing row is by hand. Its step 12 (T-0777, no recipe step above) has a Player seat without the create-actors permission press Send out of an empty row: the refusal notice, no new actor, the row still empty; it skips on a world whose Player may create actors.

### Fixtures

- **Kept, `lib/org-faction`**: an `acks-extras.faction` actor, the village's card.
- **Kept, `lib/org-warband`**: an `acks-extras.group` actor holding one stack of four
  bodies over any world monster (`acksExtras.lib.groups.addStack(warband, monster,
  {count: 4})`).
- **Kept, `lib/org-gang`**: an `acks-extras.group` actor holding one stack of three
  bodies, built the same way.
- **Kept, `lib/org-chief`**: a world character actor, the warband's officer, with
  hit points above zero.
- **Kept, `lib/org-place`**: an `acks-extras.location` actor with an empty roster.

Each is `api.fixture(marker, "Actor", {name, type})`. Each step starts by asserting
the shape it needs and writing it where it differs: the faction's and the group
actors' `system.units` are `[]`, the gang's `system.unit.parentGroupUuid` is blank,
the warband's `system.unit` names the chief as `officerUuid` with
`officerMoraleBonus` 3 (an invented figure), the gang's `officerUuid` and
`officerMoraleBonus` are blank and null, and the place's `system.roster` is `[]`.
Two disposable groups and one disposable faction (step 9) are made through
`api.create` and swept by the ledger.

### Steps

1. Add a row on each kind of host. `const org = acksExtras.lib.org;`
   `const top = await org.addRow(faction, "", {label: "Village row"})`, then
   `const band = await org.addRow(faction, top.key, {label: "Band row"})` and
   `const lone = await org.addRow(warband, "", {label: "Gang row"})`. *Observable:*
   each answers `{ok: true, key}`, the faction's `system.units` holds two rows, the
   second with `parentKey` the first's key, the warband's holds one, and every row's
   `holderUuid` is blank. `await org.addRow(faction, "nope")` answers
   `{ok: false, reason: "noRow"}` and writes nothing.
2. Fill the rows and find a holder. `await org.setHolder(faction, top.key, warband.uuid)`,
   `await org.setHolder(faction, band.key, gang.uuid)` and
   `await org.setHolder(warband, lone.key, chief.uuid)`. *Observable:*
   `org.orgHostOf(gang.uuid)` is `{host, row}` with `host.uuid` the faction's and
   `row.key` the band row's; `org.orgHostOf(warband.uuid).row.key` is the top row's;
   `org.orgHostOf(chief.uuid)` names the warband as host and the lone row, and
   `org.orgHostOf(faction.uuid)` is null.
3. Nest and count. `await acksExtras.lib.groups.setParentGroup(gang, warband.uuid)`,
   then `org.orgChart(faction)`. *Observable:* the top row's `count` is 7, the band
   row's is 3 and is `covered: true`, the chart's `total` is 7, the top row's
   `officer.name` is the chief's, and `empty` is 0.
4. A chieftain's part reaches a gang. Read `gang.system.commandMorale`.
   *Observable:* it is the gang's own `unit.morale` plus 3, the warband's part, with
   no faction chart change. Set the chief's hit points to 0
   (`chief.update({"system.hp.value": 0})`) and read it again: the 3 is gone. Set them
   back and mark the chief dead instead (`chief.toggleStatusEffect("dead", {active:
   true})`): the 3 is gone again. Clear the status and the part returns on the next
   read.
5. Send out. `const before = foundry.utils.deepClone(faction.system.units)`, then
   `await org.sendOut(faction, band.key, place.uuid)`. *Observable:* `{ok: true}`, the
   place's roster holds the gang's row, the gang's `unit.parentGroupUuid` is blank,
   `faction.system.units` equals `before`, the warband's row now counts 4 and the
   gang's row is no longer `covered`, and `org.locations()` lists the place with the
   gang as an outermost group carrying the band row (`inside: false`). A second
   press changes nothing.
6. Recall. `await org.recall(faction, band.key)`. *Observable:* the gang's parent is
   the warband's uuid and the place's roster is empty again. `await org.recall(faction,
   top.key)` answers `{ok: false, reason: "topRow"}` and writes nothing.
7. Send out of an empty row. Add a row under the top row labelled "Open band" and
   `await org.sendOut(faction, open.key, place.uuid)`. *Observable:* `{ok: true, made:
   true}`; a group actor named "Open band" exists and the row names it
   (`api.track(result.group.uuid, "Actor")` at once); the place's roster holds it.
   Pressing again answers `made: false`.
8. Join, a twin and leave. `await org.join(warband, faction, top.key)`. *Observable:*
   `{ok: true, moved: [lone.key]}`, the faction's rows hold the lone row under the
   top row with its key as it was, and the warband's `system.units` is `[]`;
   `org.chartOf(warband).below` names the faction's rows beneath its own, and
   `org.orgHostOf(chief.uuid).host` is now the faction. Write the lone row back on
   the warband by hand (`warband.update({"system.units": [rowCopy]})`) and read
   `org.orgChart(faction).rows`: the row is marked `twin: true`, and
   `org.orgHostOf(chief.uuid).host` is still the faction. Press `org.join` again.
   *Observable:* `moved: []`, no row twice on the faction and the warband's rows
   cleared. Then `await org.leave(faction, band.key)`. *Observable:* the gang hosts the band
   row at the top of its own chart, the faction no longer holds it, and
   `org.orgHostOf(gang.uuid).host` is the gang. `await org.join(gang, faction,
   top.key)` puts it back under the top row. (Leave lands on the leaving row's own
   holder, so `org.leave(faction, lone.key)`, whose holder is the chief, a lone
   actor, answers `{ok: false, reason: "holderNotGroup"}`.)
9. The delete path. With `api.create` make a disposable group and a disposable
   faction, give the faction a row naming the group, and read `org.orgHostOf` for
   it. Delete the group. *Observable:* `org.orgHostOf(groupUuid)` is null and the
   row reads `empty: true` in `org.orgChart(faction)`. Delete the faction.
   *Observable:* a second disposable group named by it answers null at once.
10. Who belongs. With the gang's row on the faction, `faction.system.hasMember(gang.uuid)`
    is true and `faction.system.headcount` is 8: the warband's 7 once, the gang
    inside it not added again, and 1 for the chief's row; the made group holds no
    bodies. Record a nonzero standing on the faction toward the
    party (`acksExtras.factions.addStanding`), then set the band row hidden
    (`hidden: true` on the row, `system.units` written whole) and open a reaction
    roll against the gang from a player seat. *Observable:* the faction's standing
    row is absent from the player's dialog and present in the Judge's.
11. Teardown. `api.sweepTracked()` for the disposables and the made group; quote
    its result. Reset the kept fixtures to the shape the fixtures section names,
    remove the standing row step 10 wrote, and clear the chief's status.

### Not walked

The sheets that draw the two views and the Roll are later slices; the gestures for
join, leave and "make its own" are walked below. The influence feature's Morale
button reads `commandMorale` through `moraleRatingOf`, which is unchanged; the step 4
read is the proof, and the button itself is not walked.

## Join, leave and make its own

The model is [ORGANISATION.md](ORGANISATION.md), "A group's own gestures". Walked on
the primary GM seat through the rendered sheet, a click on each control, with the
writes read back from the stored rows. Step 8 also wants a player seat.

### Fixtures

- **Kept, `lib/org-wander`**: an `acks-extras.group` actor inside no group, holding one
  stack over the kept monster `lib/org-monster` (`acksExtras.lib.groups.addStack(group,
  monster, {count: 3})`). Its `system.unit.officerUuid` is the kept actor
  `lib/org-chief`. Found by marker. A step that needs a shape asserts it at its start:
  `system.units` empty, `system.unit.parentGroupUuid` blank, and no faction card
  naming it (`acksExtras.lib.org.orgHostOf(group.uuid)` is null).
- **Kept, `lib/org-wander-faction`**: an `acks-extras.faction` actor with empty
  `system.units`.
- Built when the walk needs them and swept by the run's ledger (`api.track` the uuid
  read back at once): the two cards step 6 makes.

### Steps

1. Open the group's sheet (`group.sheet.render(true)`). *Observable:* the first line of
   the body, `.acks-extras-group-faction`, reads Faction, **None**, with
   `[data-action="joinFaction"]` (Join a faction…) and `[data-action="makeFaction"]`
   (Make its own…) and neither Leave nor Open. Hover each button: a tooltip says what
   it does. The line wraps at a narrow window and both buttons stay reachable, down to
   the window's narrowest.
2. Click `[data-action="joinFaction"]` and close the picker with its close control.
   *Observable:* nothing written (the faction's rows and the group's rows are as they
   were) and no notification.
3. Click `[data-action="joinFaction"]` again, choose `lib/org-wander-faction` in the
   picker's `select[name="faction"]` (it lists every faction in the world) and press
   Join. *Observable:* an info notification; the faction's `system.units` holds one row
   labelled with the group's name, holding the group, with no parent; the group's
   `system.units` is empty; `org.orgHostOf(group.uuid).host` is the faction. The sheet
   redraws: the line reads the faction's name, "listed there as" the group's name, with
   `[data-action="openFaction"]` and `[data-action="leaveFaction"]` and no Join or
   Make its own.
4. Click `[data-action="openFaction"]`. *Observable:* the faction's own sheet opens.
5. Click `[data-action="leaveFaction"]`. *Observable:* an info notification; the
   faction's `system.units` is empty and the group's holds the same row under the
   same key, at the top, holding itself; the line reads None again.
6. Click `[data-action="makeFaction"]`, the group hosting step 5's one row. *Observable:* a new
   `acks-extras.faction` actor named as the group, its `system.leaderUuid` the chief's
   uuid (the group's officer), holding that row; the line names it. Read its uuid from
   `org.orgHostOf(group.uuid).host.uuid` at once and `api.track` it. Leave it, then
   blank the group's `system.unit.officerUuid`, make another, track it, and read its
   `leaderUuid`: blank. Leave it too, and put the officer back.
7. A group with a chart. The group hosts the one row from step 5, key K. Add a second
   row under it, `org.addRow(group, K, {label: "Under"})`, and join the kept faction
   through the sheet. *Observable:* both rows on the faction with their keys and
   parents as they were, the group's `units` empty, and `org.chartOf(group)` answers
   the subtree from the faction's rows. Leave: both rows come back to the group.
   7b. Join under a row. Write three rows on the kept faction by API (a top, a row beneath
   it, a second top marked `hidden`), click `[data-action="joinFaction"]`, choose the
   faction and a row, and press `[data-action="cancel"]`. *Observable:* the footer's actions
   are `join` then `cancel`, the dialog closes, and nothing is joined (the group hosts its two
   rows, the faction its three). Click Join a faction again and read the
   picker's `select[name="under"]`. *Observable:* its first option has a blank value and is
   selected; the rest are the faction's rows in reading order, the nested row indented
   with no-break spaces and the tops not, the hidden row listed to the GM; its
   `aria-label` and `data-tooltip-text` say what the field does and name the group. Choose a
   faction card that holds no row: Under refills to the first option alone; choose the kept
   faction again: its rows return. Press Join with the nested row picked. *Observable:* the group's
   top row stands under that row on the faction, the group's second row still under it, the
   faction's own three rows unmoved. Leave, then Join with At the top: the top row has no parent. In
   step 8, after choosing the kept faction in the player's picker, Under lists the top
   and the nested row and never the hidden one. The faction's rows stay until the next run's shape step.
8. Player seat. Give the player Owner on the group and nothing on the kept faction,
   join as that player, open the group's sheet and join the kept faction. *Observable:*
   a warning that the seat cannot edit the faction, naming it (the `notOwner` refusal),
   and both documents unwritten, the plan having refused before its first write. With
   the player at Observer on the group the line shows without any button. Restore the permissions.
9. Teardown. `api.sweepTracked()` for the two cards step 6 made; quote its result. Put
   the kept faction's rows empty, the group's rows empty and its officer back to the shape the
   fixtures section names.

### Not walked

A group that is a row in another group's chart shows no line, which is read from the
stored shape (`org.factionLineOf(gang)` answers `hidden`) and not walked on a sheet.
The faction's own sheet drawing the joined group's tree is S12's.

## The aura reach and the item carrier

**What offline proves** (`tools/test-aura-reach.mjs`, `test-item-use.mjs`, `test-item-run.mjs`): the filter and its null cases, the pulse table, the snapshot's area in pixels, the raise's verdict and the Region asked of core, the seam's contract and the claim, the records, the press check, Undo, the card model and the fuse. It proves nothing of Foundry's own behavior.

**Fixtures.** Marker `lib/aura-bearer`: a monster token on a gridded scene, linked, carrying a gear item whose `flags["acks-extras"].itemRun` is `{activation: {kind: "toggle"}, rows: [{key, reach: {pulse: "standing", radius: {value: "<invented feet>"}, filter: {}}}]}`; two more tokens (an ally, a foe) at known distances; one unlinked body. Build them by API with `api.fixture`; invented figures only. `tools/live/lib-aura-bearer.mjs` walks steps 1 to 8 on the GM seat alone and keeps them under `lib/aura-scene`, `lib/aura-bearer`, `lib/aura-ally`, `lib/aura-foe`, `lib/aura-far`, `lib/aura-unlinked`, the items `lib/aura-gear`, `lib/aura-gear-blank` and `lib/aura-unlinked-gear`, and a `-token` marker for each body. Each step writes the shape it needs first: the fixture scene viewed, tokens placed and shown, hit points full, no defeated status, no reach up.

**Steps and observables** (world relaunch first: `documentTypes.RegionBehavior.aura` is read at launch).

1. Relaunch the world; `game.documentTypes.RegionBehavior.includes("acks-extras.aura")` is true; `ready` is clean; core's Create Behavior list shows "ACKS Item Reach".
2. `acksExtras.lib.auraReach.support()` answers `{ok: true, missing: []}` on the world's build.
3. `raise` on the fixture token: a Region attached to the token exists with one aura behavior; move the token and the Region follows; hide the token and the Region hides; delete the token and the Region is gone. Raise with a blank radius: refused with the line, nothing created.
4. A hand-made aura behavior (core's Create Behavior, empty config) does nothing when a token crosses it.
5. Set the bearer's hit points to 0: its Region is deleted and `acksExtras.bearerDown` fires with `hp`; repeat with the defeated status alone (cause `defeated`). [I] the effect's parent may be an `ActorDelta` for an unlinked body: check the unlinked fixture.
6. `snapshot(scene, {token}, range)` and `snapshot(scene, {point}, range)`: the tokens inside, not the bearer; a range in pixels from a probe contains none.
7. Delete the Region by hand while a toggle is up: the item's `state` clears and the records carrying its activation id are gone.
8. A spell, an ability with no activation and an unflagged item still act as before (the system's card; the cast engine for a spell).

Teardown: the run's own products are swept by id (`api.sweepTracked({only})`): the disposable token, the plain item and ability, the cards they post, and any Region left on the fixture scene. The fixtures stay.

**An always-on Region** (offline: `tools/test-aura-reach.mjs`, `tools/test-item-run.mjs`). What creates it: a token that is a combatant of a started combat and whose actor holds an item with no `itemRun.activation` and a row whose `reach` has `engaged: true` and a `turnStart+enter` pulse, on the primary GM's window, at Begin Combat, at a combatant's creation, at a round change, and when the bearer is revived or revealed. There is no API call that makes one. Find it with `token.attachments.regions`, the Regions holding an `acks-extras.aura` behavior whose `system.activationId` satisfies `acksExtras.lib.auraReach.logic.isEngagedActivation`; a raised toggle's Region on the same token does not. Drive: put the combat on a scene whose grid is the engagement square, begin it, count those Regions against the bodies, then delete the combatant, the combat or the token and read them gone while the toggle's stays. [W] A metre scene's radius, the ring against the adjacent square, a diagonal neighbour and the cost of a moved body are the walk's.

**S8b-1: the gear the carrier runs** (offline: `tools/test-gear-run.mjs`, `tools/test-item-run-cards.mjs`, with `tools/importer/test-recipe-content.mjs` reading the real corpus for the equipment paragraphs). Markers `lib/aura-gear-once`, `lib/aura-gear-save`, `lib/aura-gear-standing`: a monster token each, linked, on a gridded scene, carrying the item the importer minted for its shape (build with the Beastman import run, then Generate a creature whose gear axis picks the row; or copy the minted item from a generated creature onto the fixture). Three more tokens at known distances: a subject of the bearer's own group and kind, one of another group, one of another kind. A Player seat owns one subject. Re-import the equipment tables first: the recipe gained a qualifier figure. Figures are the imported ones, never typed.

Steps and observables (the S8a steps above first; the world is already relaunched):

1. Press the once-item through its sheet or `item.use()`. *Observable:* each admitted subject holds one record whose `rollMods` part is the imported figure, `endsOn: ["attack"]`, `managed`; a subject of another group or kind holds none; one the filter could not settle is listed for the Judge to tick; the next attack of an encouraged subject shows the part and ends the record. Override the figure in the Ruledata Browser and press again: the new figure, with no re-stamp. Revert the radius override to nothing: the press is blocked for a Player and warns a Judge, and nothing is written.
2. Raise the save-item (`item.use()`; the item's `state` reads active), then walk a subject into reach and start its turn in reach. *Observable:* a prompt per moment for a subject not immune; the press (the owner's or a Judge's) rolls the save on the presser's seat. A failed save writes the condition (status from the catalogue, no hard-coded id) with a turn-life of the subject's next start; it is gone at that turn and gone when the item is lowered. A passed save writes the immunity window: the next moment for that subject prompts nothing, and a second item of the same kind on the field prompts nothing either. Delete the card message's flag or send a second press: refused as applied.
3. **The relayed Player save.** From the Player seat press Roll on its own subject's row; the GM's client writes the records. *Observable:* the records carry the item's immunity window as the IMPORTED figure in turns (check `flags.acks-extras.itemRun.dueAt`, the world time it ends at, and that no `duration` is written), with the item's page reference as `rollMods.cite`, and the card's entry reads applied; lower the item: the condition goes and the window stays, then advance the world clock past `dueAt` and the window is gone; repeat the press from the seat (or from a second tab): refused. A press on a subject the seat does not own is refused.
4. Play the standing-item and walk a subject in, then out. *Observable:* one effect on the subject under a fixed id (check `_id` is the same for a second standing-item of the kind); walk in again: no second write (`_stats.modifiedTime` unchanged); leave: the effect is gone. Stand a subject in two standing-items of the kind and leave one: the part stays and its `itemRun.activationId` is the other's. Lower the first with the subject inside both: the part is written back at once.
5. **Morale.** With a subject holding the standing part, press its Morale button with the page on and again with the system's skip-dialog key held. *Observable:* the page lists a ticked row named for the item with its figure; the skip-key roll's notice reads the same figure and the score the roll adds carries it. A reaction roll (Influence → a tone page) lists no such row. Walk the subject out and roll again: no row, no notice.

Not walked by these steps (S8b-2's): the presses on the sheets, the group stack row's deploy-then-act, the HUD, the token glyph, the item sheet's Effect rows and the editor's reach group. **Not built in S8b-1**: the chat presenter (the raised-item card, the whispered save card and their button handlers), the "In reach of" sheet strip and the morale card's "In reach of" line; their data models are `item-run-card-logic.mjs`.

Teardown: `api.sweepTracked()`.

**S8b-1b-ui-a: the raised card and the whispered save** (offline: `tools/test-item-run-presenter.mjs`, `test-item-run-cards.mjs`, `test-roll-card.mjs`). Fixture marker `lib/aura-cards`: the `lib/aura-bearer` scene and bearer, with the toggle item's row `{pulse: "turnStart+moveIn", save, conditions: [<a catalogue key>], filter: {}}` and invented figures; a Player seat owning one body and not another. Teardown: `api.sweepTracked()`.

- **W1** Raise outside a fight with bodies already inside. *Observable:* one raised card, each body a waiting row with a distance whose tooltip names the measurement, the bearer in its own section undetermined, zero whispers.
- **W2** Start a fight. *Observable:* one whisper per body per initiative, its recipients equal to the owners of the body's token (`testUserPermission`), Judges included.
- **W3** From the Player seat press Roll the save on its own body's row, on the whisper and on the raised card. *Observable:* the records read back on the actor, the entry applied on both cards, a second press refused, no Apply anywhere, a non-owner sees no Save, and the body is asked again at its next initiative under a new entry.
- **W4** Two overlapping bearers of one item kind. *Observable:* one prompt per body; lowering the first hands the condition to the second, lowering both deletes it.
- **W5** Lower. *Observable:* conditions go, the immunity window stays, a re-raise skips the immune body.
- **W6** Walk a body out and back, and add a body the filter refuses. *Observable:* muted rows ("Out of reach", "Not a target") in soft ink, not bold; Check range again re-lists them without a prompt.
- **W7** Undo an applied entry from the seat that applied it, from an owner of the body, and try it from a seat that is neither. *Observable:* exactly the stored record ids go, the entry reads Undone, the third seat has no Undo, and a forged relayed Undo is refused.
- **W8** On a waiting row the Judge's Save goes through and whispers a warning line to the Judges; a Player owner sees the row waiting with no press.
- **W11** Hash an untouched card (a party save or a cast card) before and after. *Observable:* identical captures.
- **W12** Raise an item whose row has `showReach` true. *Observable:* the Region is drawn to a Player; with false, to the Judge alone.

**S8b-1b-ui-b: the strip, the morale line, the edge distance and the ticks** (offline: `tools/test-item-run-presenter.mjs`, `test-item-run-cards.mjs`, `test-item-run.mjs`, `test-influence-records.mjs`, `test-cast-range.mjs`). Fixture markers: `lib/aura-strip` (a character and a monster, each linked with a token on the `lib/aura-bearer` scene, the monster owned by the Judge and the character by a Player seat) and `lib/aura-morale` (a henchman of the character, with the morale page's subject its own). Figures are the imported ones, never typed.

- **W9a** Open the character's sheet (Actors sidebar → the character) with the bearer's save-item raised and the token inside its reach. *Observable:* an "In reach of" strip above the tabs, inside the sheet's scroll frame, one row for the item tagged Save owed, the bearer's name as the Player's own view shows that token's name, a distance in feet whose tooltip says it is measured between nearest edges, the reach with its page, and a Save button naming the target. Step the token out of reach: the strip is gone. A seat that owns neither the character nor any body in reach sees no strip.
- **W9b** Press Save on the strip. *Observable:* the entry on the raised card reads applied under the same moment key a card press writes, the strip row's tag changes to Failed or Immune with its turns left, a second press is refused, and no role is read: the Player seat's press works and a seat owning the actor but not the token is refused.
- **W9c** Put a standing item's body in reach. *Observable:* a row tagged Always on carrying the imported figure and the rolls it names, its tooltip listing the parts, nothing to press. Pass a save, then read the Immune row against `flags.acks-extras.itemRun.dueAt` on the immunity record and the world time: the turns left equal the remaining seconds over a turn, rounded up.
- **W9d** Roll morale for the henchman with the Influence page open (Influence → the morale page) while it stands in a standing item's reach. *Observable:* the card's working lists "In reach of <item>" with the figure and the record's page, and the row's tooltip names where the figure came from; a spell's record on the same page keeps its own label.
- **W9e** Place two tokens touching, then one square apart, then diagonally one square apart, on a square scene, and on a hex and a gridless scene. *Observable:* the raised card's distance reads 0′, one square's feet and one diagonal square's feet. This is the one step that proves how the real grid counts a point on a cell edge, which the offline pins assume.
- **W9f** On the monster sheet, tick Count in for the bearer, then Count out. *Observable:* the item's `reach.filter.self` reads `count` then `no`, an open prompt for the bearer is struck by Count out, a lowering and re-raise shows the bearer counted as the item left it, and a seat that does not own the item sees neither control. Repeat with a standing item raised: Count in holds one standing part on the bearer's actor carrying the card's activation id, and the bearer's row reads Always on with the part and the page in the Result's tooltip and no Save for the Judge's seat or a Player's; Count out takes exactly that part off and leaves every other effect on the actor; Count in again and lower the item: the part is gone. Raise it again with the bearer still counted (the item kept the choice): the part is held and the row reads Always on from the raise, with no press.
- **W9g** Use a once-only item whose filter answers null for a body (a unit clause across groups). *Observable:* the card lists the body under Could not be settled; a seat owning the item sees Count in, a seat owning only the body sees neither the row nor the control; ticking moves the body into the use (a part written under an applied entry for a use with no save, the body's own Save open for one with a save) and writes nothing to the item.
- **W9i** Raise a standing item (E9's shape: a toggle with a standing reach and a unit filter) whose filter answers null for a body of another group, with that body inside the ring. *Observable:* the raised card lists the body under Could not be settled for a seat owning the item, with a Count in whose tooltip says it lasts while the item stays raised; a seat owning only the body sees neither the row nor the control. Count in: the row moves to the table reading Counted in, the body's actor holds one standing part carrying the card's activation id, and the item's flags are unchanged. Step the body out of the ring and in again: the row mutes, the part comes off, then both return. Step an uncounted body held under Could not be settled out of the ring: it leaves that list (no muted row is made of it), and walking back in lists it again; a Check range again with one outside does the same. Do the same under a prompting reach (a turn-start item): the body leaves Could not be settled and reads Out in the table, never both, and walking back in with the filter still unsettled lists it under Could not be settled with its Out row gone. Press Check range again with a body the filter admits inside (one of the bearer's own group): its row reads Always on, not Waits for its moment, with no Save for the Judge's seat or a Player's, and hovering the Result names the part held on it and the item's page; step it out and in again: the row mutes, then reads Always on. Lower the item: the part is gone, and a re-raise's card lists the body under Could not be settled again.
- **W9h** Open the character's sheet while a card changes (a prompt opens, a token walks in). *Observable:* the open sheet's strip updates without a reload. Not proved offline: the hooks that re-render it.

`tools/live/lib-aura-cards.mjs` walks W1 to W9 (a to i), W11 and W12 on the GM seat and a real Player seat together, the ownership-gated presses clicked in the Player's own page. W10 prints SKIP: a creature comes of the village Roll, which `lib-beastman-warband.mjs` walks. It keeps scenes `lib/aura-cards-scene`, `-scene-hex` and `-scene-gridless`, monsters `lib/aura-cards-save-bearer`, `-save-bearer-2`, `-standing-bearer`, `-once-bearer`, `-mine`, `-other`, `-ally` and `-morale`, the character `lib/aura-cards-char`, items `lib/aura-cards-save-item`, `-save-item-2`, `-standing-item`, `-once-item` and `-once-save-item`, and a `-token` marker for each body. Its figures are invented and registered for the run under the document `live-aura-cards`.

Teardown: `api.sweepTracked()`.

**T10: the engaged reach** (offline: `tools/test-item-run-presenter.mjs`, `test-item-run-cards.mjs`, `test-item-run.mjs`, `test-aura-reach.mjs`, `test-organisation-axes.mjs`). Walked by `tools/live/lib-aura-engaged.mjs`, which is written from the code and not yet run. The model is `MODEL.md`, "The engaged card" and "The strip's engaged states", and the Region's lifecycle in "An always-on reach's Region"; this recipe is the walk.

*Fixtures*, each found by its marker (`flags.world.fixture`) and built carrying it where none stands. A generated body is not an `api.fixture` create, so build it by the generator, `api.track` each uuid it made and `api.mark(uuid, marker)` the one that is the fixture.

- `lib/aura-t10-unit`: a group (or a warband holding groups) of beastman bodies generated with the engaged trait, through the organisation generator from an imported template: open the template (Actors tab → the family's template → **Generate**, or drop it on a group), pick the kind whose page holds the trait, and read on one body's ability item the `engaged` row whose `reach.engaged` is true. Needs the book imported; a world without it has no such template, and the walk says so and stops. Place two bodies as bearers on a gridded scene.
- `lib/aura-t10-subject`: a body (the script builds a `monster`, whose stored save target the carrier reads back) whose actor gives the Player seat's user OWNER, with a linked token on the scene and a save the row names (read the row's `target` off the item, never from memory). `lib/aura-t10-man`: a second body of a kind the row's filter admits, not owned by the Player. `lib/aura-t10-ally`: a body on the bearers' own side, which the opposing filter refuses.
- The Player seat: the world's provisioned Player user, owning one bearer's actor at OWNER and nothing else; step 5 raises that to both bearers.
- A square scene (`lib/aura-t10-scene`) and a combat (`api.create`, tracked). Each step asserts the shape it needs at its start: the scene's grid, the bodies' positions, the combat's round, and that no engaged card of the run's own is left from the step before.

*Steps and observables.* A moment is read off the chat: the engaged cards are the messages whose `flags["acks-extras"].itemRunCard.kind` is `"engaged"`, one per subject per initiative.

1. **Adjacency first, on the alternating-diagonal setting,** inside a begun combat, since an engaged Region stands only then. Set the scene's `grid.diagonals` to the alternating rule, then put the subject orthogonally beside a bearer, diagonally beside it, and two squares away. *Observable:* the subject's sheet shows the "In reach of" strip row for the first, and not the third; record what the diagonal square reads, since the offline pins assume how the real grid counts a point on a cell edge. A two-by-two bearer's ring follows its edge.
2. **The Region count.** Begin the combat with the bodies in it. *Observable:* the Regions on the scene whose behavior's `system.activationId` satisfies `acksExtras.lib.auraReach.logic.isEngagedActivation` equal the T10 bodies; delete the combat: zero, and a raised toggle's Region on the same token stays.
3. **A turn-start prompt.** Advance to the subject's turn with a bearer adjacent. *Observable:* one engaged card for the subject and the moment, one row for the item kind with every adjacent bearer of that kind named in "Engaged by", and the save whispered to exactly the owners of the subject's token (`testUserPermission`), a Judge among them.
4. **A step-in prompt.** On the subject's own turn, step out of the square and back in. *Observable:* a prompt for the step in; the same step taken on another body's turn prompts nothing, and the subject is asked at its own turn start. A second kind asked at the same moment is a second row of the same card.
5. **Not engaged.** From the Player seat owning one of two bearers on a row: the row shows no Not engaged and no read line, and nothing else in the window reaches the press. Give the seat both bearers (`actor.update({ownership: {[userId]: 3}})`, by the GM's seat): click **Not engaged** in the chat card. *Observable:* the row closes reading who closed it, no record on the subject and no save written, the whisper no longer offers a roll. Undo on the closed row: open again, with its Save and its Not engaged, and the moment key held again.
6. **A failure.** The subject's owner presses Save from the whisper, the chat card and, again on another moment, the sheet's strip, with the die rigged low (the rig is the machine's, in `TEST_ENVIRONMENT.md`). *Observable:* the entry reads Failed on the card with the condition and the timed interval named in its well; one record on the subject under `acksExtras.lib.itemRun.logic.lastsRecordId(kindKey)` whose `itemRun.dueAt` is the world time plus the row's turns and whose turn-life names the fight and the subject's combatant, counting those turns in rounds; the strip row reads Failed with its rounds left. Delete the combat: the record stays on the subject, its turn-life gone and its `dueAt` the sooner of its own and the clock plus the rounds still to count, while the Region and the strip row go.
7. **A pass.** A new moment, the die rigged high. *Observable:* one record under `immuneRecordId(kindKey)`, the card reads Saved with the immunity it gave (or Saved alone and the page where none is imported), and the strip row reads Immune with its rounds left while the fight runs. The next turn start asks nothing of that kind.
8. **Undo.** Undo an applied entry. *Observable:* exactly the stored record ids go, the entry reads Undone, and a record a later entry replaced under its fixed id stays.
9. **A hidden bearer.** Hide a bearer's token. *Observable:* its Region reads `hidden` true, since it hides with its token as core's attachment makes it (it is not deleted), and the reach passes a hidden bearer by: a subject beside only it has no strip row and no prompt at its turn start; reveal it: the next moment prompts.
10. **Timings** (a Region per T10 body is the cost the design carries): (a) the Region count against the bodies, step 2's; (b) the wall time to deploy a warband with T10 against one without; (c) the median of ten `{animate: false}` moves of a T10 body against a non-T10 body; (d) one pass moving every body. *Observable:* the figures, quoted. A median over 250 ms on (c) is a finding for `architect`, not a fix.
11. **Shots.** The engaged card in chat and the subject's strip, each at a 320 px window, with the closer's user name cropped out of the closed row's "Not engaged · name".

Teardown: `api.sweepTracked()` for what the run built (the scene, the combat, the cards and whispers its fixtures posted, every body it generated, listed by id as `track` printed it), and the ownership the walk gave the Player seat set back by a write read back at the start of the next walk, since a rollback is a second write. The fixtures stay.

**S8b-2: the presses, the HUD, the glyph and an item's effect rows** (offline: `tools/test-item-run-row.mjs`, `test-item-run-hud.mjs`, `test-reach-glyph.mjs`, `test-gear-effect-store.mjs`, `test-stack-row-press.mjs`, `test-group-deploy.mjs`, `test-aura-reach.mjs`). Walked by `tools/live/lib-aura-presses.mjs`, on the GM seat and a real Player seat together. The models are `MODEL.md`, "The aura reach and the item carrier" (the sheet rows' presses, the HUD, the glyph, the item sheet's effect rows, the editor's reach group, the strip) and `GROUPS.md`, "A body sent out carrying its item"; this recipe is the walk. Every press and every editor control gates on Foundry's own ownership (`isOwner`, the store's `editable()`, and for the stack row `canDeploy`, the group's owner with Create Tokens), so a seat's refusal is read off the surface, never off a role.

*Fixtures*, each found by its marker (`flags.world.fixture`) and built carrying it where none stands. Figures are invented and registered for the run under the document `live-aura-presses`; nothing printed is typed.

- The `lib/aura-cards-*` fixtures (S8b-1b-ui-a): the scene `lib/aura-cards-scene`, the monsters, the toggle item `lib/aura-cards-save-item` and the once-only item `lib/aura-cards-once-item`.
- `lib/aura-press-char`: a character whose actor gives the Player seat's user OWNER, with a linked token on the scene, carrying a toggle item and a once-only item (the second is a stack of one, so a press can use it up).
- `lib/aura-press-item`: the toggle item on that character, `itemRun.activation.kind` `toggle` with a standing or turn-start row and an invented radius.
- `lib/aura-press-group`: a group actor holding a generated stack whose `gen.carry` names one equipment row whose item the carrier runs, with a share of two. The stack is made from the imported equipment tables (the Beastman import run, then Generate); a world without them has no such row, and the walk says so and stops at step 3.
- `lib/aura-press-place`: a location that carries `system.gmNotes`, or the empty-place prune takes it seconds after ready; the group is filed under it.
- The Player seat: the world's provisioned Player user, owning `lib/aura-press-char` and nothing else until step 3 gives it OWNER of the group by a write read back. Create Tokens is the world's permission for the role and is read, never changed.

Under `own: <tag>` every marker becomes `<marker>@<tag>`. Each step asserts the shape it needs at its start: the fixture scene viewed, the bodies placed and shown, the item lowered and not used up, the ownership read back.

*Steps and observables.*

1. **The sheet rows' presses.** Press **Raise** on the toggle item's row in the monster sheet's Inventory tab (Actors tab → the monster → Inventory), then **Lower**; before it, open the once-only item's sheet (Actors tab → the character → Equipment → the item) → Details tab → Effect rows → the row's Edit → Reach group, read "How it is used" as Used up, and tick **Each use spends one** (the control, not the API; the walk's fixture writes the stored shape directly). *Observable of the box:* it is drawn only while the stored kind is `once` (a toggle's group shows none), a tooltip names the item's Quantity, a reload of the world keeps it ticked, and the Player seat's copy of the window, owning the item, ticks and unticks it while a seat that does not own the item sees the group disabled. Then press **Use** on the once-only item. Repeat on the character sheet's Equipment tab gear rows, and then on the Token HUD (right-click the token; the item's control in the right column). Do all three on the GM seat and again on the Player seat, in the Player's own page. *Observable:* the tag reads Raised then Lowered and the HUD control carries `active` while raised; a once-only item reads Ready then, once Use has spent one of its count (the box is ticked, so a stack of one reads a count of none and the item stays, and a stack of three reads two; a once-only item that names no `uses` keeps its count and its press, which the unit suite pins), Used up with its row press off and its HUD control absent; each press is `Item#use` (one raised card per raise, never two). On the Player seat the character's presses work and the monster's do not exist: a seat that does not own the item reads the tag and sees no press, and the HUD draws no control for it. Read the HUD control's `aria-label` ("<item> · Raise", "· Lower", "· Use"), its empty `data-tooltip`, and that its picture is the item's own where imported, else `icons/svg/aura.svg`.
2. **Card.** Press **Card** on a raised item's row. *Observable:* the chat log scrolls to that raise's card (`cardOfActivation`) and the console stays clean. Delete the card's message and press Card again: read what it does and report it, since the offline suite does not pin that case.
3. **The stack-row press.** Open `lib/aura-press-group`'s sheet (Actors tab → the group) as the group's owner on the GM seat. *Observable:* the stack row reads "{n} carry {item}" with the share's provenance in its tooltip, and a press is drawn only where the seat can deploy and would own the body that acts: read `game.user.can("TOKEN_CREATE")` on the Player seat first (the role's world permission is read and never changed here); with the Player holding no ownership of the group the row draws neither the line nor a press (the sheet asks for its stack-row controls only where the seat can deploy), and with OWNER of the group written and read back the press is drawn on that seat where Create Tokens is true and the seat owns the stack's base actor, and not otherwise (report which of the two the world gave). Then, on the GM seat: (a) with no carrier out, press Raise: one body is sent out by the group's own placement (on the group's token, else the middle of the scene), carries the item, and the item is raised through that body's copy; the group's roster record for that body has `carries` naming the row. (b) With the carrier now out on the viewed scene, press Lower: it acts through that body, and no second body is sent out. (c) With every slot of the share spent on bodies that are not here, the row keeps its line and draws no press. (d) A press in a seat that is not the group's owner never sends a body.
4. **"and n more".** Two bearers of one engaged item kind (T10's fixtures) adjacent to one subject, the subject's actor sheet open. *Observable:* the "In reach of" strip has one row for the kind, the nearest bearer's, reading "and 1 more", its tooltip naming the other bearer as that seat is shown the name; a single bearer reads no such text; a non-engaged reach never collapses.
5. **The glyph.** Raise a reach on `lib/aura-cards-save-bearer` with a subject inside it. *Observable:* the subject's token on the GM seat carries one child named `REACH_GLYPH_NAME`, drawn from `icons/svg/aura.svg`, at the middle of the token's right edge; hover the token and read the readout text over it (one line per reach, the state tag added for a Judge and the body's owner); the token outside the reach carries none; lower the reach and the glyph is gone within a moment. On the Player seat: with the row's `showReach` unticked the Player's own token inside the reach shows no glyph and no readout; tick Players see the ring and the glyph appears there; untick it and it goes. The glyph is a child of the token and never of `token.effects`, and the actor holds no Active Effect for it.
6. **The item sheet's effect rows.** Open `lib/aura-press-item`'s item sheet (Items sidebar or the character's Equipment tab → the item) as its owner. *Observable:* an effect-rows group at the end of the Details tab, **Add row**, then **Edit** and **Delete** on a row, and nothing on any other tab. Add a row, open the editor, and write each field of the row and of its reach group, reading each back off `flags["acks-extras"].itemRun`: *How it is used* (`activation.kind`; Raised and lowered, Used up, Always on), *A distance or Engaged* (`rows[].reach.engaged`), *Who counts* (`reach.filter.side`), *Kinds counted* and *left out* (`reach.filter.kinds`, `exceptKinds`), *Players see the ring* (`reach.showReach`). The radius ("Reaches") and an imported unit read as read-only text. A change that moves one control writes that control's path only: the others come back as stored. On a seat whose store is not editable (the Player on an item it does not own, observing it) the group lists rows with no Add, Edit or Delete, and the editor opened any other way writes nothing.
7. **The reach group's two holds.** *Observable:* while the item is raised the *How it is used* select is disabled and its tooltip says to lower the item first; lower it and it is enabled. With Engaged picked, the row's reach holds the engaged pulse; switch back to *A distance* and the stored engaged pulse is gone (any other stored pulse stays).
8. **The windows at a narrow width and a raised type size** (`ui-layout.md`). The monster sheet with the strip, the character sheet's gear rows, the group sheet with a stack-row press, the item sheet with its effect-rows group and the editor with the reach group, each at 320 px wide and again with `--acks-fs-base` raised. *Observable:* every control (the presses, Card, the strip's text, the stack-row press, Add row, the group's selects) is reachable by scrolling; nothing is cut off at the foot; the HUD controls and the readout show at the raised size; the glyph keeps its slot on a resized token.

Teardown: `api.sweepTracked()` for what the run built, listed by id as `track` printed it (the carrier bodies the stack-row press sent out, the cards and whispers the presses posted, any Region left on the scene), and the ownership the walk gave the Player seat set back by a write read back at the start of the next walk, since a rollback is a second write. The fixtures stay.

## A Player's welcome-version write

Covers `patches/welcome-version.mjs`. The walk needs both seats at once, the GM's and a
real Player's, and it only shows anything while the stored welcome version is older than
the running system version. A GM reload during the walk ends that window, so the Player's
reload comes before any reload of the GM's. The walk is `tools/live/lib-welcome-version.mjs`
(`node tools/live/run.mjs lib-welcome-version`).

**Fixtures.** None. The subject is the world setting `acks.welcomeMessageVersion`.

### Steps

1. GM seat. Read `game.settings.get("acks", "welcomeMessageVersion")`; where it is not
   "14.1.0", set it, `await game.settings.set("acks", "welcomeMessageVersion", "14.1.0")`.
   A GM reload rewrites it to the current version and the world is shared, so the value
   is asserted at the start of every walk and not trusted from the last.
2. Player seat, a real one, with its console recorder attached before the page loads
   (a recorder attached after `ready` saw none of `init`, `setup` or `ready`). Reload it.
   *Observables:* the welcome dialog shows; the console holds no "lacks permission" line
   naming the setting; and `game.settings.get("acks", "welcomeMessageVersion")` on the
   Player's seat still reads "14.1.0".
3. GM seat, without reloading it: read the setting again. *Observable:* "14.1.0", the
   value the Player's load left alone.
4. Teardown. Set the setting back to the value step 1 read; the scripted walk does this
   in a `finally` and notes the value before and after. A GM's reload also restores the
   current version. There is nothing else to remove.

## The Org chart and Locations tabs

Marker `lib/beastman-warband`. Walked by `tools/live/lib-beastman-warband.mjs`. The family
template is the library's own Beastman template, found by its cookbook id as `monsters/family-roles`
describes (`docs/monsters/TESTING.md`); it is read, never marked or written. The walk rolls that
template, since that is what a user's import produces, and stops as blocked where the library holds
none or two.

### Fixtures

- The library's family template — the one library document whose `flags["acks-extras"].cookbook.id`
  is the family's. **Its shape is asserted before anything is rolled** (the walk's first step): for each
  variant option it prints the recipe parts with role `leader` and their `when.units`, and fails by name
  where no variant has a leader part that reaches a unit word the variant's encounter lines name.
- `lib/beastman-warband` — a faction card. Find by marker; build with
  `api.fixture("lib/beastman-warband", "Actor", {type: "acks-extras.faction", ...})`. The walk
  rewrites its `system.units` to one empty top row naming the template at the start of the run.
- `lib/beastman-warband-place` — a location. It carries a `system.gmNotes`, or the empty-place
  prune takes it seconds after ready. Build one the same way. Its roster is emptied at the start of the
  Locations step, and again at its end.

Under `own: <tag>` every marker becomes `<marker>@<tag>`. The Judge seat that sorts first is the
active GM; read `game.users.activeGM` in the same call as a measure.

### Steps

1. **Generate** — Actors sidebar tab → the family template → Generate. *Observable:* a root group
   named for the template exists with one row whose `holderUuid` is empty and `gen.template` is
   the template; its sheet is open and shows the Organisation section. No creature and no faction card was
   made. A Roll of the top card that makes a village makes the faction first and writes the village
   onto it, then deletes the now-empty root group: **wait for the faction to hold its rows, and for the
   root group to be gone, before reading**; the Generate window then shows the faction on its Org chart tab.
   A roll of a gang or warband makes no faction card and keeps its root group, and a roll on a host already
   on a faction writes onto it, making no second card and deleting nothing. Count the Actors tab before
   Generate and after Generate (one more: the root group), and name what the Roll made and deleted from the
   Roll's own result (`created`, `deleted`, `made`), never from a diff of the Actors tab. A village Roll's expected
   list: the faction card in `created`, one group for each warband row and each part row, each prototype its
   stacks name, and each leader; the root group in `deleted`; **no other group**. *Observable:* the faction's top
   rows are one for each warband and one for each part; no row stands for the village; the chieftain is the
   faction's `leaderUuid` and no group's officer; the faction's `flags["acks-extras"].organisationGen` names the
   template; no group is left with no stacks; every group in the Roll's `made.groups` is some row's holder,
   and each part row's group holds its one stack; the faction's `img` is the root group's (the plate where
   one was imported). A Roll on a row below the top, or a root group already holding stacks or a second row,
   makes its groups as before (unit-tested, `tools/test-org-write.mjs`, `tools/test-org-run.mjs` and
   `tools/test-generate-host.mjs`). A part row draws no Roll, and a Roll given one is refused.
2. **Add** — on the Org chart tab press **+ Warband**. *Observable:* `units` gains an empty row
   under the top row; its card reads "Not rolled, not filled in." with a pen and, where a template is
   known, Roll; a card holding something has no die.
3. **Roll one card** — press Roll on the empty top card; answer the panel (variant first, Found in
   Wilderness, State Lair, so the top unit is one a leader part can name). *Observable:*
   the row's `holderUuid` is written at once (nothing to save), rows beneath it hold groups too, the top
   row records the variant it rolled, and the Judges' card is whispered. A Roll on a host already on a
   faction makes no second faction card. **Roll at random** fills every empty card the same way.
   **What a Roll made is read from the Roll's own result.** The walk wraps the page's
   `acksExtras.monsters.rollOrganisation` for the run and keeps each resolved result; it tracks every uuid in
   the result's `created` (groups, prototypes, leaders, the faction card, a pot) the moment the Roll resolves,
   never from a census of the Actors tab, and restores the original in its teardown. A prototype the Roll
   reused (`reused`) is not the run's and is not tracked.
**The Roll panel's two readings (board 1a).** Press Roll at random (a card's Roll on a chart with no variant yet opens
the same panel). *Observable:* between Optional rules and the buttons, **Where the page is silent** lists the choices the
picked variant can reach (a rounding, the two choices of a split, each branch group of the line), each a select preset to
what the evaluator takes, and **This roll will make** lists the line read for the place and state, then each part with its
die expression, its chance and a tooltip carrying its page reference; **no number is thrown to draw it** (the Actors tab
and the world's chat are unchanged until Roll is pressed). Change the variant, Found in, State or a rule: both sections
redraw to that pick's figures. Roll is never held waiting on a choice. *Observable, per state:* the list holds only the parts
the Roll would make in that state, so a part that applies to a unit only the lair's tree stands on is absent under Wandering
and present under Lair (Chance lists what either side could make and reads the lair line); with Special troops on and the
split shares imported, the three imported shares stand in the list in place of the recipe's.

**Design by selection (board 1b).** Press **Design by selection** in the tools strip (drawn only while an empty card has a
family to roll). *Observable:* the same panel with a **Units** fieldset: a row for each empty card below the top with a
share select and a die; the share select offers exactly the shares the evaluator splits by in the state and rules picked
(the imported three with Special troops on, else the recipe's own, none where no level is one they name), and it is rebuilt
when the state, a rule or the variant changes, a pick no longer offered going back to "Rolled". A troop select appears for a
unit only while the picked share is the special one, which only the imported shares carry. Pick a share on a unit and press
OK: the unit's row `gen` holds `shareKind` (and `troop`) and its `kind` the unit word of its level before the Roll, in one
write to the host, and the filled unit takes the share. The unit's die rolls that row alone, **at its level** (the row's
`kind` is read from the side's line, never blank), with all below it, and removes the slot; the other units stay empty. A pick
left on "Rolled" writes no key. A slot whose level the state does not name one unit for (Chance when the two sides word it
differently, or a level below the bodies) shows "Not offered" with no controls and is left empty by OK.
The unmapped inputs (a unit's trait, the village row, guard, caster and dependant counts) are not drawn: each would need a
row field the Roll reads as `inherit` (the Roll reads `trait`, `shareKind` and `troop` only).
4. **Edit** — press the pen on the first filled card whose group has stacks (a unit of units has none, so the
   top card of a village is not it): the card turns to a form (troop select with off-the-bands
   types marked, bodies, Clear the leader where one exists, Remove, Done); change the bodies, press Done. *Observable:* the
   group's stack `size.initial` and `size.current` are the new figure, the card reads **set by hand** with a
   tooltip naming the total the Roll threw (`gen.rolled`) and never below the bodies it records. With a body
   on a map the Judges are whispered and the write still lands. A badge on a card, where the roll drew one,
   puts its tooltip text in a notice when pressed (`#notifications .notification`).
   **The count die (slice g).** On a chart where a stack recorded dice (`gen.formula` with a die in it; the step rebuilds the
   host and rolls it again where none did), type a count by hand and press Done, then press the pen: the form draws a dice-icon
   button beside Bodies whose tooltip names the formula and the stack's page. With `CONFIG.Dice.randomUniform` rigged
   (`() => 0.9999`, every die at its lowest face, restored in the teardown), press it. *Observable:* the stack's `size.current`,
   `size.initial` and `gen.rolled` all equal the formula's lowest total (`new Roll(formula).evaluate({minimize: true})`),
   `gen.thrown` holds the dice thrown (all 1), the Bodies field and the card's count tooltips name the formula, the dice and
   the total, and the card no longer reads set by hand. A label typed in the form and not saved, and a count typed beside it, before the
   press: the label is still typed and unsaved afterwards (the row's stored label unchanged) and the die's count stands over the typed one. A part row, where the chart has one, draws the same die.
   Not walked: a Player seat's view (the unit cases cover `countDieOf`'s ownership gate) and a row with bodies on a map.
   **Rank frames (board 1h).** *Observable:* each leader's head and each rank-and-file card's art sits in a
   frame whose class is `acks-extras-pf--file` (hairline), `--champion` (solid), `--sub` (double) or `--chief`
   (double, spot colour); the frame's `aria-label` and a word on the card say the rank ("Rank and file",
   "Champion", "Sub-chieftain", "Chieftain"), and the word's tooltip says what the chart read it from. The role
   is read from the officer and the unit it leads, never from a name: no leader is the rank and file; a unit
   of bodies only is a champion's; a unit of units is the chieftain's at the top of the chart and a sub-chieftain's
   anywhere below it. The four lines differ in weight and style, so they read without colour. A badge's press
   puts its tooltip text in a notice, which a keyboard cannot otherwise reach. The walk derives each card's
   expected role from the world's data (the group's officer, the rows beneath the card, its `parentKey`, or the
   `gen.tier` the Roll recorded) and asserts the drawn frame equals it, so a chart that draws only the rank and
   file proves nothing: it **asserts a leader exists after the Roll** (the rolled variant's recipe names a leader
   that reaches a unit word), and then the chieftain frame on the top card and a champion frame where a unit of
   bodies has an officer.
   **Clear the leader.** In a card's pen, the officer line's **Clear** is drawn only where the card's group
   has an officer and the seat owns the host and the group. *Observable:* pressing it blanks `system.unit.officerUuid` at once, and where that officer is the host faction's
   `leaderUuid` (the village chieftain on the top card) blanks `leaderUuid` in the same press, while a lower card's
   officer leaves it as it was (the walk clears a lower card first, then the top); no checkbox or empty tick is
   drawn in the form. The rest of the officer line is walked in "The officer line", below.
5. **Send out and Recall** — **start by emptying the kept place's roster and reading that it is empty**, and
   change tabs without writing (`sheet.changeTab("locations", "primary")`, never the host-rewriting setup).
   Press Send out on the **top** card, pick the place; open the **Locations**
   tab and read the chips with it active. *Observable:* the place's roster holds the group and a chip for its row stands on
   the place. Recall on the top row is refused by design (`org.recall` answers `topRow`), so the top group stays
   on the roster until the step's end empties it. Then press Send out on a **row below the top whose group stands
   inside its parent row's group**: the roster holds it and its `unit.parentGroupUuid` is blank; its chip row on the
   Locations tab offers Recall; Recall on that chip takes the group off the roster and puts it back under the group its
   parent row holds. **Nested chips (board 1i):** a group sent whole that holds
   other rows' groups draws one chip with its held groups' chips inside it (`.acks-extras-org-chip--holds`
   holding `.acks-extras-org-chip--inner`, each with a count whose tooltip names the group and the place). On a
   freshly opened sheet about 320 wide the chips wrap under one another: no chip's right edge passes the frame's
   and `.window-content` does not scroll sideways.
6. **Expand all, Collapse all** — *Observable:* Collapse all leaves every branch card with
   `aria-expanded="false"` and a count of rows and bodies beneath it; Expand all leaves none folded.
7. **Remove** — Org chart tab → a card's pen → **Remove from chart**; a row with rows directly beneath it asks
   first (naming the rows that move and where), a row with none does not, and with the client setting
   `confirmRemoveRows` off ("Ask before removing several chart rows", Settings tab → Game Settings → ACKS II — Extras)
   nothing asks. The walk reads the setting first, forces it on, answers one ask, removes a row with none beneath it,
   turns it off for the top row's Remove (counting open dialogs before and after the press), and
   restores the value read, in a `finally` too. *Observable:* **only that row** leaves `units`; the rows that stood
   directly beneath it are still on the host with the removed row's parent (or the top) as their parent, and no other row
   changes parent; **every group, prototype and leader is still in the Actors tab, checked by uuid**; a line above the
   chart names the rows that moved and where, and says nothing where none moved; **Dismiss**
   closes it and changes nothing else. **On a group's own top row** (a group whose first row names itself),
   Remove writes the group's `units` once: the rows beneath it stand at the top of the group's chart, no group is
   un-nested, and no document leaves the Actors tab. The walk drives this through `org.unlistRow`,
   the call the press ends in, on two groups it makes; the press on a group sheet's own top card is not walked.
8. **A narrow window, on a freshly opened one** — close the sheet, reopen it and resize it to about 320 wide
   (an open window's descendants keep the sizes they had before a type change, so measure the new one).
   *Observable:* `.acks-extras-org__scroll` has `overflow-x: auto` and scrolls, and `.window-content` does not
   scroll sideways. **Reach:** focus each button and link in the box in turn; each one's rectangle meets the box's
   after the focus scrolls it into view, so every control on the tree is reached by keyboard and by scroll.
   **Position survives a re-render:** set the box's `scrollLeft` to a nonzero figure, press Expand all (which redraws
   the sheet); the box reads the same `scrollLeft`, because `scrollable` names it (`faction-sheet.mjs`, `group-sheet.mjs`).
9. **A Player seat** — a row marked hidden, and each row beneath it, is drawn on no Player's
   sheet and counted in no total; on the root group's sheet the same chart shows above the stacks.

### Teardown

`api.sweepTracked({only})` removes what the run made without a marker: the host Generate made, and the
groups, prototypes, leaders, faction card and pot a Roll made (each tracked from the `created` of the Roll's own
result). The kept fixtures stay, the setting is put back and the wrapped `rollOrganisation` is restored first.

### Not walked

A Player seat (step 9) and the root group's sheet are read from the context code and the unit suites
(`tools/test-org-tree.mjs`, `tools/test-org-chart-ui.mjs`), not driven. The Judges' chat card a Roll whispers
is not in the Roll's result, so it is neither tracked nor swept from it. The plate's picture needs its
register row, which is not built.

## The officer line

Marker `lib/officer-line`. Walked by `tools/live/lib-officer-line.mjs` (steps 1 to 8) and, for step 9,
`tools/live/lib-officer-assign.mjs` (marker `lib/officer-assign`). Boards 1q, 1r and 1y of the chart-row
verbs board. Where: Actors sidebar tab → a faction → Org chart tab → a card's pen → the officer line.

### Fixtures

- The library's family template, as in "The Org chart and Locations tabs": read, never marked or written;
  the walk stops as blocked where the library holds none or two, or where no variant's leader part reaches
  a unit word.
- `lib/officer-line` — a faction host. Find by marker; build with
  `api.fixture("lib/officer-line", "Actor", {type: "acks-extras.faction", ...})`. The walk rewrites its
  `system.units` to one empty top row naming the template at its start, rolls that top card with all below it
  through the page's own `rollOrganisation` (wrapped for the run, so every document the Roll makes is
  tracked from the Roll's result), and rewrites the units to one empty row again in its teardown. That Roll
  leaves one row whose group names an officer and records `gen.leader`, which is the row Make mints for.
  A row rolled before the record existed has no `gen.leader` and offers no Make.
- A library actor other than the template, for the compendium officer of step 6. Read only; the step is
  not walked where the library holds none.
- `lib/officer-assign` — step 9's faction host. Find by marker; build with
  `api.fixture("lib/officer-assign", "Actor", {type: "acks-extras.faction", ...})`. It needs no library
  template: the walk makes its own groups and actors (`api.create`, tracked), rewrites the host's
  `system.units` at its start and to empty in its teardown, and sweeps its own products.

**The rule the steps assert:** each control is rendered only where Foundry's own test passes and is not
rendered at all otherwise. The tests are the actor's limited permission (Open), the actor's delete
permission (Delete actor…), `game.user.can("ACTOR_CREATE")` (+ Make), and ownership of the host and of
the card's group for Make, Clear and Delete actor… (the two documents `org.editRow` checks and writes).
No test reads `isGM`.

### Steps

1. **Make** — in a card's pen whose line is empty (step 3 empties one). Press **+ Make the <officer>**.
   *Observable:* the group's `officerUuid` is a new world actor, not the cleared one and not any other
   row's officer; it carries `flags["acks-extras"].generated.templateUuid` of the chart's template, no
   `organisationPrototype` mark (so no Delete treats it as a minted prototype), and the morale part the row
   recorded in `gen.leader.moraleBonus`. The line then reads live. The button's tooltip says it makes the
   leader only, with no gear or mount rolled. The walk tracks the uuid at once, read from the group. A live
   line draws the actor's own portrait in a frame; an actor with no image draws no frame.
2. **Open** — press **Open** on a live line. *Observable:* the officer's own sheet renders.
3. **Clear** — press **Clear** on a live line. *Observable:* the group's `officerUuid` is blank and the
   actor is still in the world; the line reads empty ("No <officer>") with **+ Make** and no Open or Delete
   actor….
4. **Delete actor…** — press it on a live line. *Observable:* a confirm opens (the dialog count rises by
   one); **No** changes nothing, the link stands and the actor is in the world; pressing again and answering
   **Yes** deletes the actor and blanks the link, and the line reads empty with + Make, not deleted. Only a
   delete made outside the chart leaves a dangling link.
5. **Deleted by hand** — close the card's pen (Done), then delete the officer from the world as the Actors
   tab's delete does, and press nothing. *Observable:* the open sheet redraws by itself; the card's officer
   line reads deleted with **+ Make** and **Clear** and no Open or Delete actor…, the card's head frame is
   marked deleted, and the group still names the deleted uuid (the redraw writes nothing). Deleting the
   faction's leader the same way shows the faction's leader line as deleted with its own **Clear** and a
   tooltip and **+ Make the chieftain** (where the faction holds a village's `organisationGen` record
   and the seat may create actors); Clear blanks `leaderUuid`, and the blank line offers + Make the same way.
   + Make sets a new leader on the faction. + Make on the deleted card line sets a new officer in place of the dead link.
   **Driven by API:** the delete is the call the Actors tab's delete ends in, not a click on the tab.
6. **After a reload** — set a compendium actor as a second row's officer through `org.editRow`, then reload the
   GM seat with the browser's own reload (`location.reload()`, a timed wait for ready). *Observable:* on the
   first draw of the card's pen a world officer and the compendium officer both read live, neither deleted
   (the chart's read is `readAfterIndex`, never `fromUuidSync` alone, so a pack that has not built its index
   is not read as empty); the compendium officer offers Clear and no Delete actor….
7. **The Player seat** — the Player must own the host and the row's group, or there is no pen and the step
   passes for nothing: the GM sets both to Owner by API, and sets the officer to Observer for the Player with
   an Observer default, so the Player has no delete right over it. *Observable:* on the Player's own page
   `host.isOwner`, `group.isOwner` and the officer's limited permission are true and its delete permission is
   false; the Player sees **Open** and **Clear** and **Delete actor…** is not in the DOM. **Read the world's
   `ACTOR_CREATE` permission on the Player's page and record it** (the roles that may create, from the
   `core` `permissions` setting). With the officer cleared by the GM, **+ Make** is in the DOM where Players
   may create actors and absent where they may not; where it is shown the walk presses it, tracks the actor
   it made, and reads the officer written. The branch the world's permission does not give is not walked,
   since the walk reads the permission and never changes it.
8. **Make on a faction's top row** — with the top row's officer cleared and the faction's `leaderUuid` blank,
   open the top card's pen and press **+ Make**. *Observable:* the group's officer is a new actor and the
   faction's `leaderUuid` is that actor. Then clear the top row's officer again, set `leaderUuid` to another
   world actor, and press **+ Make** once more: the card's officer is a newer actor and `leaderUuid` is still
   the other one, never replaced. A Make on a row below the top, or on a group host, writes no leader
   (unit-tested in `tools/test-org-write.mjs`). The faction's ownership is the host's, which `org.editRow`
   already checks.

9. **+ Officer and a dropped actor** (`tools/live/lib-officer-assign.mjs`, marker `lib/officer-assign`, board 1y) —
   a faction host the walk rewrites to a warband row (its group names officer A), a part row (`gen.part`; its
   group's stack names a source creature) and a second part row (its group has no stack), a root group host with
   one row, and a stray group; every actor and group is the run's own, made with `api.create` and swept.
   *Press:* open the part row's pen. The line reads "No officer" with one button, **＋ Officer** (named
   "Add an officer", its tooltip ending "Or drop an actor on this line."), and no Make, no Clear and no Open.
   Press it: the group's `officerUuid` is a new world actor named by the row's label, of the source's type
   and image and without the source's `organisationPrototype` mark (a copy of the source), or, on the row
   whose group stacks name none, a blank actor of the generator's default type; no morale figure is written.
   The line is then the ordinary one (Open, Clear, Delete actor…) and names the actor alone in the neutral
   frame, with no role word. *Drop:* a real drag on a warband row's line, dispatched as `dragstart` (on the
   sheet, carrying `{type: "Actor", uuid}`), `dragover` (with an **empty** DataTransfer, as a browser's is
   until the drop), `dragleave` (`relatedTarget` outside the line) and `drop` (carrying the payload). While
   over, the line has `is-drop-target` (a dashed outline), shows "Drop to make <name> this row's officer"
   and hides its controls; after `dragleave` and after the drop nothing shows. The drop makes the dropped
   actor the row's officer with a null morale figure, the replaced actor is still in the world, and the
   faction's members and parent are unchanged (the sheet's own drop did not fire). The same drop works on a
   part row's line, and on a root group host's chart (its stack count is unchanged). A group, the faction
   itself, a party and a domain (the run's own) dragged over a line show no target, and dropped there change
   nothing. *Seats:* the Player owns the
   host and the third row's group and only observes the first two. On a row whose group it does not own the
   line has no `data-org-drop` and no + Officer, and a drop on it writes nothing; on the row it owns the line
   is a drop target, + Officer is in the DOM exactly where the world gives Players `ACTOR_CREATE` (read and
   recorded), and a drop writes the officer by the Player's own ownership.
   **Driven by script:** the events are dispatched on the rendered elements, not made with a pointer; a
   Player's press is walked where the world permits creating actors.

### Teardown

`api.sweepTracked({only})` removes the run's own products by id: each Roll's `created` and each minted leader
read from its group. The wrapped `rollOrganisation` is restored first, the kept host's rows go back to one
empty top row and the Player's ownership of it is dropped. The marked host stays. Step 9's walk resets its
own host the same way and sweeps the groups, actors and presses' products it tracked.

### Not walked

A press of the faction leader line's **+ Make** by a seat that is not its owner. A press by a seat that
lost ownership between the render and the press (the press checks again before its first write; unit-tested
as `officerControls` and read from the handlers). A compendium officer's Open, which needs a document the seat
may test.

## The row verbs

Marker `lib/row-verbs`. Walked by `tools/live/lib-row-verbs.mjs`. Boards 1o, 1p, 1s, 1v and 1x of the chart-row
verbs board. Where: Actors sidebar tab → a faction → Org chart tab → a card's pen → the form's foot (Remove from
chart, Delete…). The two settings are under Settings tab → Game Settings → ACKS II — Extras ("Ask before removing
several chart rows", "Warn before deleting chart rows"); the saved linked-actor choice has no setting screen.

### Fixtures

- `lib/row-verbs` — a faction host. Find by marker; build with
  `api.fixture("lib/row-verbs", "Actor", {type: "acks-extras.faction", ...})`. The walk rewrites its `system.units`
  at its start (a warband row over two gang rows) and to none in its teardown.
- The run's own documents, made with `api.create` and tracked: three groups (the warband's and the two gangs'),
  one linked officer set as the first gang's officer, and one prototype carrying the module's
  `organisationPrototype` flag that the warband's stack names. A group's stack data is written by the walk's `seed`;
  the shape it writes is the group sub-type's own and was not checked offline.

**The rule the steps assert:** Remove is drawn on `host.isOwner` alone, since it writes only the host's rows; Delete…
is drawn on `host.isOwner` and `canUserModify(user, "delete")` on every group the Delete takes; Undo on
`game.user.can("ACTOR_CREATE")` and `host.isOwner`; each linked actor the seat may not delete is a plain "stays"
line. No test reads `isGM`.

### Steps

1. **Remove** — pen on the warband → **Remove from chart**. *Observable:* a confirm opens (the dialog count rises
   by one), naming the rows that move; answered yes, only the warband's row leaves `units`, the gangs stand at the
   top with no parent, no actor is deleted (each uuid still resolves), and a line above the chart names the rows
   that moved.
   - **1b. The template passes down.** Seed a row carrying the library's family template (found by cookbook id
     `mm.familyBeastman`) over one empty row, then Remove the template row. *Observable:* the lifted empty row's
     own `gen.template` is the family's uuid, its card offers **Roll**, and a Roll through
     `acksExtras.monsters.rollOrganisation` fills it. The run tracks what the Roll made. Where the family is not
     imported exactly once, 1b is reported not walked.
2. **The warning** — pen → **Delete…**. *Observable:* a dialog opens with one tick, on, naming the officer.
   **Cancel** writes nothing: the rows, the groups, the prototype and the officer stand, and the three settings read
   as they did. **Delete** with the tick on deletes the groups, the prototype and the officer and leaves a strip
   with **Undo** and a dismiss; **Undo** brings every document back with the same uuid, the gang's `officerUuid`
   resolving to the restored officer, the rows merged back, and the strip gone. **Delete** with the tick off keeps the
   officer.
3. **Don't warn me** — tick it and press **Delete**. *Observable:* `warnBeforeDeletingRows` reads false and
   `deleteLinkedWithRow` reads the tick's state, together; Undo restores.
4. **One-click** — with the warning off, pen → **Delete…**. *Observable:* no dialog opens, the saved choice is
   applied (the officer is deleted), the strip shows, **Undo** restores by the same uuids (a token's actor link
   resolves again where one was placed; the walk reads the actor by its uuid and places no token), and after the
   browser's own reload the strip is gone.
5. **The Player seat** — the Player owns the host and only observes the groups. *Observable:* on the Player's own
   page `host.isOwner` is true and the group delete right false; the form's foot has **Remove from chart** and no
   **Delete…**. With the groups owned, **Delete…** is drawn exactly where `canUserModify(user, "delete")` is true on
   the Player's page (the walk reads it and never changes the world's permissions).

A row whose group is the host itself, a root group's own top row, offers no **Delete…**. The control is absent,
and Remove is unchanged. This is unit-tested (`deleteOffered` with `takesHost`) and not walked: this host is a
faction, so none of its rows holds the host.

### Teardown

The settings are put back to the values read first, the Player's ownership is dropped, the host's rows are cleared, and
`api.sweepTracked({only})` removes the run's own documents by uuid (what an Undo re-created is tracked again by
uuid). The marked host stays.

### Not walked

The group-deleted card (its Roll and Remove are read from the context code and the unit suites), a token on a scene (step 4 reads the restored actor by uuid), Undo after a reload (memory only, by design), a
Delete of the row a sheet's own group holds (it deletes that group and the sheet with it), and the Player's own
Delete press.

## S9a: E2, the fuse item

Offline: `tools/test-item-run.mjs`, `test-item-run-fuse.mjs`, `test-item-run-cards.mjs`, `test-item-run-presenter.mjs`, `test-gear-run.mjs` and `test-vehicles.mjs` (the structure writer); `point-pick.mjs` has no suite of its own, so the pick is proved by step 9 alone. The model is [MODEL.md](MODEL.md), "The aura reach and the item carrier" (the fuse item) and "The item runner's cards"; the ruling is [DECISIONS.md](DECISIONS.md), 2026-11-25, "A fuse item is lit, not thrown". Walked by `tools/live/lib-aura-fuse.mjs` on the GM seat and a real Player seat; written from the code and not yet run. Where: the item's use control (hotbar, or Actors tab → the body's sheet → the item), then the Chat tab's cards. World relaunch first only if the vehicle sub-type is new to the world.

**No house rules in this recipe.** The owner: "No shipping house rules please." The page prints a light, a fumble and a delay, and no spot, range, miss or scatter. So a step never asserts a throw range, a scatter after a failed light, or a limit on how far Move the spot may go (it has none: a far spot is accepted). A step that would only pass by the module inventing a rule is a finding, not a check.

### Fixtures

Found by marker (`flags.world.fixture`) and kept. Each step asserts the shape it needs at its start: the scene viewed, tokens placed, hit points full, the item's quantity, no fuse record on the bearer, no combat unless the step makes one, the Player seat's ownership.

- `lib/aura-fuse-scene`: a gridded scene with a square grid.
- `lib/aura-fuse-bearer`: a linked monster body with a linked token (`-token`), carrying `lib/aura-fuse-item`, a stack of the fuse item. **Real path:** import the Beastman book, open the family template (Actors tab → the family's template → **Generate**), choose the Gear axis's E2 row and a Variant, and read on the generated body an item whose `flags["acks-extras"].itemRun.activation.kind` is `fuse` and whose `variant` is the body's breed key; copy that item onto the fixture (or keep the generated body as the bearer, marking it with `api.mark`). A world without the book has no such row; then say so and use the fallback. **API fallback:** the walk builds the item with live references into an invented registry document (`live-aura-fuse`), shaped as `monsters/gear-run.mjs` `fusedItem` writes them, and a `burst` row whose reach names the save and the share a pass takes off. The walk prints which figures it read back.
- `lib/aura-fuse-item-blank`: a second item whose references name a row with no `fumble` figure, for the blank step.
- `lib/aura-fuse-near`, `lib/aura-fuse-far`: linked monsters with tokens, one inside the burst's area at the bearer's spot and one outside it. `lib/aura-fuse-player`: a `character` owned by the Player seat (OWNER), a token inside the area, with a stored save figure (asserted at the step's start; where none can be set the Save and Apply legs print SKIP with the reason).
- `lib/aura-fuse-vessel`: a vehicle actor with a token, `system.shp.value` set (a blank current value is refused `noHull`), placed outside the bearer's area and inside the area around the spot Move the spot sets. The Player seat's ownership of it is written by the steps that need it.
- The run's own products, made with `api.create` or `api.track` and swept by id: a disposable bearer, item and token for the deleted-token step, a disposable one-count item for the last-one step, the combat and its combatants, and the cards its client posted that name a fixture item.

**Dice.** The walk rigs `CONFIG.Dice.randomUniform` on the page that rolls: on core 14 a value near 0 throws the top face of every die and a value near 1 a 1 (the rig reads from the top), and one constant reaches the light's d20, the fuse dice and the burst's dice alike, so the GM page is rigged for the light and the burst and the presser's page for a Save. The walk reads what was rolled off the stored card (`roll.natural`, `fuse.count`, `rolled`) and never predicts it. The rig is restored after each press.

### Steps

1. **Light, not lit.** Use the item with a mid die. *Observable:* a card titled for the item's light with the row "Light" reading Not lit, a target cell with a tooltip naming the parts and the page, the line "The fuse is not lit.", no Move the spot or Set it off now, no Active Effect on the bearer carrying `flags["acks-extras"].fuse`, the item's quantity unchanged.
2. **Light, fumble.** Use it with a die at the fumble band. *Observable:* the stored card (`itemRunCard`) holds `outcome: "fumble"` and became the burst table at once; its `spot` is the bearer's token centre; no fuse record was ever on the bearer; the quantity fell by one; the bearer's own token is a row of the table and the far body is not.
3. **The item is used up.** A disposable item with a quantity of one, fumbled. *Observable:* the item no longer resolves.
4. **A blank figure.** Use the blank item. *Observable:* the card reads "The Judge decides.", a blank "Fumble range" row whose cell shows no number and whose tooltip is the page reference alone, nothing rolled (`roll` null), no fuse record, the item still held.
5. **Lit outside a fight** (before any combat exists on this seat). *Observable:* a record on the bearer with `dueAt` and no `clock`, `dueAt` equal to the world time at the use plus the fuse dice's count of `timeUnit.roundSeconds()` rounds, rounded up; the note "Goes off in {n} rounds"; advancing the world clock one second short leaves it lit, the next second bursts it and deletes the record. The clock inside a fight is ledger T-0848: this leg's due moment is the module's round length, and the walk prints what a fight's round did to the world clock without asserting it.
6. **The bearer's token is deleted.** Light a disposable bearer's item, delete its only token. *Observable:* the record is gone, no burst card is posted and nothing took damage, one whispered line to the Judges names the item and the bearer, the item is not used up. (A linked actor with another token keeps its fuse, which this step does not make.)
7. **Light, lit, in a fight.** Create a combat holding the bearer, the near body and the Player's character; begin the bearer's turn; use the item with a high die. *Observable:* a record on the bearer's actor with a `clock` (`edge: "end"`, `count` read off the card, `seen` 0, the fight's id and the bearer's combatant) and a `spot` at the bearer's token centre; the card's note reads "Goes off at the end of {bearer}'s initiative in {n} rounds" with a tooltip naming the page; Move the spot and Set it off now are offered to the GM seat. Step the combat: the bearer's turn ending and beginning `count` times writes `seen` each time and bursts nothing; the next end of the bearer's turn deletes the record first and posts the burst table. *Observable at the burst:* the item's quantity fell by one, `rolled` equals the dice's total as the rig made it, the table lists the bearer, the near body and the Player's character and not the far one.
8. **The burst table.** On step 7's card: the GM seat presses Save for the near body with a failing die and for the bearer with a passing one, the Player seat presses Save for its character with a passing die. *Observable:* each entry reads `rolled`, nothing was written to any body's hit points, each row's damage is the rolled figure on a failure and the figure after the imported share on a pass (read against `acksExtras.lib.itemRun.logic.burstAmount`; a row the module cannot settle reads its reason under the name and is the Judge's), and the Player's page lists only its own character's row. The Player seat presses Apply on its character: its hit points fall by exactly the entry's `amount` and the entry reads `applied`; the Player calls `applyEntry` for the near body and is refused `notOwner` (the card draws it no button, so this is the lib's call from that page). The GM seat presses Apply all: the near body and the bearer are applied, nothing else. Undo on the near body's row gives back exactly the hit points the entry took.
9. **Move the spot.** Light again in the fight. The GM seat presses Move the spot: a banner shows; Escape cancels and the spot is unchanged. Press again and click the board on the vessel's square. *Observable:* the record's `spot` holds that point on the same scene, all five keys, and a spot far from the bearer is accepted. A Player without ownership of the bearer is offered no button, and its `moveFuseSpot` call is refused `notOwner` with the spot unchanged.
10. **Set it off now.** Give the Player seat OWNER of the bearer, press Set it off now in its page. *Observable:* the record is deleted and the burst table is posted for the moved spot, with the vessel's row and the Player's character's, and without the bearer. Before the grant the Player's `setFuseOffNow` call was refused `notOwner` and the fuse stood.
11. **Hand on.** On that table: a Player without ownership of the vessel has no Hand on and its `handOn` call is refused `notOwner` with the hull unchanged; with OWNER, the press lowers `system.shp.value` by the rolled total (never below nothing), the row reads "handed", and a second press is refused as applied.
12. **The buildings line.** *Observable:* the GM seat's table carries the line naming the rolled total and the page; the Player's does not.
13. **A fight ends.** Light in a new fight, delete the combat. *Observable:* the record holds `dueAt` and no `clock`; advancing the world clock to it bursts it.
14. **A defended subject's Damage tooltip.** Needs a world holding the imported resistance figures: give the near body a defense against the blast's type (the Defenses tab on its sheet), burst a blast row that names that type, and press Save for it. Hover the Damage figure of its row from the GM seat, press Apply, and hover it again; then give a second body no defense and compare. Run again with the Player seat owning the defended body. *Observable:* the tooltip's tail names the defense and the figures it moved, "then {label} ({source}) {before} to {after}", and where the defense left a fraction, "then Rounded {before} to {after}" after it, before the page reference, from the GM seat and from the owning Player's seat, with `data-tooltip-text` holding it and no `title`; after Apply the applied row's tooltip is the same, and `entries[key].steps` on the stored card holds the defense step (`key: "defense"`, its `label`, `band`, `source`, `before`, `after`); a defense taken off the body after the Apply leaves the applied row's tooltip unchanged; the undefended body's tooltip names no defense. A seat that owns no subject has no row to hover; `stagePart(steps, false)` (offline-pinned) is the only reader of the unnamed wording, "a defense {before} to {after}".

### Teardown

`api.sweepTracked({only})` for the run's own products, by id (the disposable bearer, item and token, the combat, the cards the run's client posted that name a fixture item or speak as a fixture); quote its result. The fixtures stay. Hit points and the vessel's hull are written at the next walk's start, and the Player's ownership of the bearer and the vessel is written back at its start, not rolled back at the end.

### Not walked

The proficiency's standing modifiers and an automatic success for a bearer who holds the proficiency (they need the imported throw figures and a bearer holding the ability), a blast row naming damage types and a body's defenses against them, a bearer with two tokens on two scenes, a burst whose scene was deleted, a use made from a Player seat's own page, the sheet-row Light press and "Lit" tag (walked in S9c), and the burst of a blank blast row.

## S9b-2: E5 the swig, E8 on-hit, E5 breakage

Offline: `tools/test-item-run-consume.mjs`, `test-item-run-presenter.mjs`, `test-item-run-cards.mjs`, `test-swig-logic.mjs`, `test-grog-breakage.mjs` (the grog's minted shape and `grogToBreak`), `test-on-hit.mjs` and `test-gear-run.mjs` (`gearPayloads`). No suite reaches the create-hook stamp (`stampConsumeItem`) or the breakage listener's install (`installGrogBreakage`), so steps 6 and 7 are their only proof. The model is [MODEL.md](MODEL.md), "The aura reach and the item carrier" (the consume item, "An outcome card from any seat"), [../monsters/MODEL.md](../monsters/MODEL.md) (the grog's breakage) and [../equipment/MODEL.md](../equipment/MODEL.md) (the on-hit card); the rulings are [DECISIONS.md](DECISIONS.md), 2026-11-25, "A swig by a drinker whose kind the module cannot tell is the drinker's owner's to settle", "A consume item's count is rolled when it is handed on with none, and a count once set is kept" and "An outcome card is posted from any seat by the speaker's ownership, and a burst never is", [../monsters/DECISIONS.md](../monsters/DECISIONS.md), 2026-11-25, "A grog breaks on its beastman bearer's defeated or dead status, never on its hit points", and [../equipment/DECISIONS.md](../equipment/DECISIONS.md), 2026-11-25, "An on-hit save's delayed damage counts turns on the world clock from the strike". Walked by `tools/live/lib-aura-swig.mjs` on the GM seat and a real Player seat; written from the code and not yet run. Where: the item's use control (hotbar, or Actors tab → the body's sheet → the item), then the Chat tab's cards; a failed save's condition on the token's status effects.

**Owner rulings this recipe checks, in the owner's words.** "No shipping house rules please": a blank figure writes nothing and shows the page reference alone, so no step asserts a number the module would have to supply. "Follow foundry permissions, don't invent new ones": a press is drawn for, and accepted from, the seat that owns what it writes, so every refusal below is proved from the Player's own page and never by rendering with `isGM` false. The pages are MM p. 56 (the swig, the grog's loss, the on-hit ammunition) and RR p. 263 (the length of a turn).

### Fixtures

Found by marker (`flags.world.fixture`) with `api.fixture` and kept. Each step writes the shape it needs at its start: the scene viewed, tokens home, hit points BELOW the maximum (a heal at full hit points heals nothing, and a pass then stores no hit-point write for Undo to give back), no condition or delayed-damage record on a fixture, each grog's count and its stamp on its own actor, the ammunition stack's count, flag and declaration, and the Player seat's ownership. Nothing is rolled back at the end.

- `lib/aura-swig-scene`: a gridded scene with a square grid, all the walk's tokens on it.
- `lib/aura-swig-bearer`: a linked **monster** whose `flags["acks-extras"].extras.types` holds `beastman` (the closed monster-type key `BEASTMAN_KIND` names), with a linked token (`-token`). **Real path:** import the Beastman book, open the family template (Actors tab → the family's template → **Generate**), choose a gear row that prints healing dice, and read on the generated body an item whose `flags["acks-extras"].itemRun.activation.kind` is `consume` and whose `drink.ownKind` is `beastman`. **API fallback:** the walk builds the item as `monsters/organisation.mjs` `drinkItem` mints it: a `drink` flag `{healDice, saveKind, condition, successHealDice, swigDice, ownKind: "beastman"}` and `itemRun.activation = {kind: "consume", uses: <ref>, left: null, bearerUuid: ""}`, where `<ref>` is a live reference `{doc, table, row, figure}` into an invented registry document (`live-aura-swig`, one row `swig` with the figure `swigs`, registered above any import as the S9a section registers its fuse figures). Every figure is invented, the cite is the invented text `Aura Swig ref`, and the walk prints what it read back.
  - `lib/aura-swig-grog`: the bearer's counted grog (its `left` is written by each step).
  - `lib/aura-swig-grog-blank`: a grog on the bearer whose `drink.healDice` is null.
- `lib/aura-swig-human`: a **character** owned by the Player seat (OWNER), a linked token, a stored save, read as human through `extras.types` holding `human` (a bare character is only `character` until the classes feature resolves its class to a race, and would land on the unknown card). Its grog is `lib/aura-swig-grog-human`: a drink flag with a save name, a condition (a status id the walk picks from `CONFIG.statusEffects`) and a success heal whose dice differ from the bearer's heal. **Each drinker carries its own grog**: the swig is the item's own actor drinking.
- `lib/aura-swig-unknown`: a **monster** owned by the Player seat with no `extras.types`, so its kind is neither the bearer's nor human or demi-human (`drinkerKindOf` answers null), a linked token, a stored save, carrying `lib/aura-swig-grog-unknown` and `lib/aura-swig-grog-unknown-blank` (a null heal).
- `lib/aura-onhit-archer`: a **character** the Player seat does not own, a linked token, a finite `system.attack.throw` (the walk SKIPs step 8 where none reads). It carries `lib/aura-onhit-launcher`, a `weapon` with `system.melee` false and `system.missile` true and `flags["acks-extras"].category` `bowCrossbow` (that is what makes `shotStack` name a stack; the name carries `bow`, so the stack it takes has `arrow` in its name), and `lib/aura-onhit-ammo`, an `item` named for arrows with `system.quantity` above nothing (reset each step), `flags["acks-extras"].nocked` true and an `onHit` flag `{saveKind, saveMod, formula, delayTurns, source, cite}` of invented figures (a non-zero `saveMod`, a whole count of turns of at least one).
- `lib/aura-onhit-target`: a **character** owned by the Player seat with a linked token and a stored save. A vessel is not needed.
- The run's own products, made with `api.create` or `api.track` and swept by id: a disposable actor created with a pristine grog (`bearerUuid` blank, `left` null) for the first-bearer leg, a disposable recipient and the items handed on to it, two disposable bodies with tokens and a grog each for breakage (one beastman, one of no kind), the combat and its combatants, and the cards its clients posted that name a fixture item or speak as a fixture. **A hand-on copy never carries the fixture marker** (a twin makes the next run's `api.fixture` throw); the walk strips `flags.world` from the copy. **Breakage deletes the grog**, so it runs on a disposable beastman and never on the kept bearer.

**Dice.** The walk rigs `CONFIG.Dice.randomUniform` on the page that rolls, as S9a does: on core 14 a value near 0 throws the top face of every die and a value near 1 a 1. The Save die rolls on the PRESSER's page; the heal, the rolled swig count of a hand-on, and the delayed damage when it falls due are rolled on the GM page (the primary GM's window runs them), so both pages are rigged for a Save that heals. The walk reads what was rolled off the stored card (`heal`, `amount`, the entry's `total` and `target`) and asserts a range, never a prediction. The rig is restored after each press. Both the attack's natural 20 (a hit) and natural 1 (a miss) are inferred rig values.

### Steps

0. **Seats and fixtures.** Both seats load with no console error from `init`, `setup` and `ready`; the invented swig count reads back on both seats; through `acksExtras.lib.actorRead.creatureKinds`, the bearer holds `beastman`, the human drinker `human` and not `beastman`, the unknown drinker none of the three; each of the human, unknown and target bodies reads a stored save target.
1. **The bearer's swig.** `left` 3, hit points below the maximum, the GM seat uses the grog with the die at the top. *Observable:* a `consume` card, outcome `heal`, its dice the drink's, `rolled` within the dice's faces, and the hit points risen by exactly `heal.amount`; `left` 3 before and 2 after on the card and 2 on the item; the card reads "Healed {amount}" with a tooltip carrying the dice, the rolled figure and the page, and "2 swigs left" with a tooltip naming 3 before and the page; neither seat is drawn a press.
2. **Spent, and uncounted.** `left` 0: use. *Observable:* no card, the notice "Nothing is left in it.", hit points and `left` unchanged. With `left` null, two swigs: each a heal, `left` still null on the item and on both cards, which draw no swigs-left row.
3. **A blank heal figure on the bearer's own swig.** *Observable:* no roll and no write (hit points unchanged); the card's outcome is `judge` with `why` `figure`, and it reads the Judge's line with a tooltip that is the page reference alone and no figure.
4. **A human drinker: the save card.** `left` 5. Use: *observable:* a `swig` card (`rowKey` `swig`) holding the save name, the success heal dice, the condition and the page, the drinker's token its one subject, no entry yet, `left` 4; the Player's page is drawn Save on the drinker's row, and the press carries `data-entry-key` (the subject's key) and `data-subject`.
   - **Pass.** The Player presses Save with both dice at the top. *Observable:* the entry is `applied`, `saved` true, `amount` above nothing, `hp` holding `-amount`, the presser the Player; the hit points rose by exactly `amount`; the row reads Saved and the amount and the Player is drawn Undo. The Player's Undo: the entry reads `undone` and the hit points are as they were.
   - **Fail outside a fight.** A new card, the Player's Save with the die at 1. *Observable:* `saved` false, one effect carrying the condition's status with the MARK (`turnMark`) and no `turnLife`, the row reading Failed and the condition's name; Undo removes the effect.
   - **Fail in a fight.** A combat holds the bearer (initiative 25) and the human (15); the bearer's turn begins, the grog is used and the Player's Save fails on another's turn, so "next turn" is unambiguous. *Observable:* the effect carries a `turnLife` `{edge: "end", count: 1, combatId, combatantId}` for the drinker's combatant, the entry's `life` `turn`; the drinker's turn begins: the effect stands with `seen` 1; the drinker's turn ENDS (the bearer's next turn begins): the effect is lifted.
5. **A drinker the module cannot tell.** *Observable:* a `swigUnknown` card naming the drinker's actor and token, the heal dice and the save kind, `left` 4; the Player (OWNER of the drinker) and the GM seat are both drawn Heal and Ask the save.
   - **Heal.** The Player presses Heal (GM page die at the top). *Observable:* the card is `resolved` `heal`, `amount` above nothing, `resolvedBy` the Player; the hit points rose by exactly `amount`; the card reads "Healed {amount}" with its tooltip and draws neither press. A second press, as the lib's own call from the Player's page (`itemRun.swigHeal` and `itemRun.swigAskSave`, since the card draws no button): both refused `applied`, nothing more healed.
   - **Ask the save.** On a new card the Player presses Ask the save. *Observable:* the SAME message is now kind `swig`, `asked` true, `askedBy` the Player, `saveName` the card's save kind; the Player's page is drawn Save with the entry key and neither Heal nor Ask the save; a Heal call is refused `applied`; the Player's Save with the dice at the top heals by the success dice and the hit points rose by the entry's `amount`.
   - **A seat that does not own the drinker.** The Player's ownership is removed, a new card. *Observable:* the Player's page reads the note "The drinker's owner chooses how this swig acts" and is drawn neither press while the GM seat is drawn both; the Player's `swigHeal` and `swigAskSave` calls are refused `notOwner`; the card stays unresolved and unasked, nothing healed.
   - **A blank heal.** The blank unknown grog. *Observable:* the Heal row shows no number and a tooltip that is the page reference alone; the Player's Heal leaves the card `resolved` `judge` (`why` `figure`), nothing written, the card reading the Judge's line.
6. **Hand on.** *Observable:* an actor created with a pristine grog gets it stamped with its own uuid and no count (`left` null). The bearer's grog (`left` null), copied onto another actor as a drop does (`createEmbeddedDocuments`, no fixture marker), is stamped with the new actor and its `left` is rolled once from the swig figure (an integer within the dice's faces, the die at the top); the source is unchanged. The bearer's grog with `left` 2, copied on, keeps 2 and takes the new stamp.
7. **Breakage.** A disposable beastman with a grog and a token; a disposable body of no kind carrying a grog flagged for the beastman. *Observable:* at 0 hit points and no status the beastman keeps the grog and nothing is whispered. Marked defeated by the token HUD's status control (Token HUD → status effects → the defeated icon; the walk prints whether the control was found and used, or the actor's own toggle stood in): the grog is deleted and **exactly one** whispered line, to the Judges alone, names the grog and the bearer; a second status event on the body (the effect rewritten, the status switched off and on) posts nothing more. The body of no kind, defeated, keeps its grog and posts nothing.
8. **On-hit.** The archer fires the launcher at the target's token (`makeAttackThrow`, attack type `missile`, `skipDialog`, the target set on the GM page's canvas with `canvas.tokens.setTargets`, as an existing attack walk does). *Observable:* a miss (the die at 1) posts no card; a hit with no target posts no card; a hit on the target posts **exactly one** `onHit` card (polled, since the post is not awaited), `itemUuid` the ammunition stack's, the save, the modifier, the formula, the count of turns and the source as the flag holds them, the archer as the subtitle, the target as its one subject, `struckAt` the world time of the strike. The Player that owns the target is drawn Save on its row (the press carries `data-entry-key`) and the row names the save. The clock is advanced a minute, then the Player presses Save failing: the entry is `applied`, `saved` false, and the target holds **exactly one** delayed-damage record (`flags["acks-extras"].delayedDamage`) with the formula, the source and the page; its `dueAt` equals `struckAt` plus the count of turns times `timeUnit.turnSeconds()`, that is from the STRIKE and not from the press. The imported modifier rides the throw: the press's `total - target` equals that of a control throw carrying `{situational: saveMod}` made on the Player's page and differs from one without (the sign is not predicted). One second short of `dueAt` the record stands and nothing is taken; at `dueAt` (GM page die at the top) the record is deleted and hit points fall by an amount within the formula's faces. A passed Save (a new hit) writes nothing: `saved` true, no record, no delayed damage on the target.

### Teardown

`api.sweepTracked({only})` for the run's own products, by id (the disposable actors, tokens, handed-on items, the combat, the cards the run's client posted that name a fixture item or speak as a fixture); quote its result. The fixtures stay. Hit points, effects, counts, stamps, ammunition and the Player's ownership are written at the next walk's start, not rolled back at the end.

### What a walker verifies (inferred, not read from a running world)

- The dice-rig mapping (a value near 0 is the top face, near 1 a 1) for the swig heal, the rolled count, the save, the attack's natural 20 and natural 1, and `resolution.isHit` following them.
- Whether `createItem` fires for items embedded at actor creation. The code is right either way (the create hook stamps with no roll, a hand-on is the only roll), but the first-bearer leg reads `left` null and the stamp after the settle.
- `fromUuidSync` resolving a token's actor for the drinker and the target (every fixture token is linked; a synthetic token actor is not walked).
- That the relayed press carries the sender's user id (`resolvedBy`, `askedBy`, the entry's `presser`).
- That the token HUD's defeated control is found by `[data-status-id]` (behind a palette toggle in core 14); the walk falls back to the actor's own toggle and prints which stood.
- That the swig's condition is the status id the walk picks, and that an end-edge turn-life lifts at the end of the drinker's turn when the combat is driven by `combat.update({round, turn})` as S9a drives it.
- That a natural 1 on the save fails and a natural 20 passes against the stored target.
- **The stand-ins.** Step 6 copies the item with `createEmbeddedDocuments`, which is what a sheet drop calls, and not a dragged row: whether a real drop copies or moves the item, and whether the sheet's own handler runs the same create, is for the walker to see (a moved item would delete the source, which the walk's "leaves its source alone" check would not see). The use is `item.use()` on the GM seat, not the hotbar or the sheet row. The human drinker is a character made human by `extras.types`, not by a class the world resolves to a race (the classes feature's reader is not walked). The defeated status is the HUD's control where found, else the actor's toggle.

### Not walked, and known gaps

A card whose save name is blank is settled by the Judge's call, walked in the next section. Out of a fight a failed swig's condition is the mark, which lifts at the bearer's first turn START, not at the end of its next turn. Not walked: an actor with several tokens (a `several` refusal), a drinker with no hit-point field (`failed`), a swig from a Player's own page (the use relays through `itemRun.useItem`), a condition the catalogue does not resolve, and the imported (non-invented) figures of the Beastman book's gear rows.

## S9c: Light and Lit, Swigs left, the Judge's call

Offline: `tools/test-item-run-row.mjs`, `test-item-run-hud.mjs`, `test-item-run.mjs`, `test-item-run-consume.mjs`, `test-item-run-cards.mjs`, `test-item-run-presenter.mjs` and `test-stack-row-press.mjs`. The model is [MODEL.md](MODEL.md), "The aura reach and the item carrier" (the sheet rows' presses, the HUD, the consume item's row, "An outcome card from any seat"). Walked by `tools/live/lib-aura-fuse.mjs` step 6b and `tools/live/lib-aura-swig.mjs` step 6 (its `leftFrom` checks), 9 and 10, on the GM seat and a real Player seat; written from the code and not yet run. Where: step 6b, Actors tab → the bearer's monster sheet → Inventory tab (the row) and the bearer's token's Token HUD (right-click the token); step 9, the drinker's sheet (Actors tab → the monster's sheet → Inventory tab, or the character's sheet → Equipment tab); step 10, the Chat tab. Every box and every press gates on Foundry's own ownership of the item (`isOwner`), never on a role; the Judge's call is the Judge's seat's alone (`judgeDeclares`).

### Fixtures

No fixture is new. Each step writes the shape it needs at its start, as the walks' `reset` does.

- **Light and Lit** (`lib-aura-fuse.mjs` step 6b): the S9a markers `lib/aura-fuse-scene`, `lib/aura-fuse-bearer` with its `-token`, `lib/aura-fuse-item` (its quantity written to 1 at the start) and `lib/aura-fuse-item-blank` (the HUD's second control, which proves the HUD drew). The scene is viewed on the GM seat (the HUD needs the token's placeable), no combat exists (the step runs before the fight), no fuse record is on the bearer.
- **Swigs left** (`lib-aura-swig.mjs` step 9): the S9b-2 markers `lib/aura-swig-unknown` (a monster the Player seat owns) with its grog `lib/aura-swig-grog-unknown`, and `lib/aura-swig-human` (a character the Player seat owns) with `lib/aura-swig-grog-human`. The unknown grog starts with `left` 2 and a stored provenance `{by: "roll", formula, total: 2}`; `reset` writes `leftFrom` null on every grog, so no step inherits a provenance. The Player's ownership of the drinker is lowered by the step and written back by the next `reset`.
- **Hand on** (`lib-aura-swig.mjs` step 6): the S9b-2 bearer's grog and the disposable recipient, as that step builds them.
- **The Judge's call** (`lib-aura-swig.mjs` step 10): `lib/aura-swig-grog-human` on `lib/aura-swig-human`, its `flags["acks-extras"].drink.saveKind` written null so the swig card names no save (`reset` writes the save name back).

### Steps

Step 6b, the fuse (`lib-aura-fuse.mjs`):

1. **Ready.** Quantity 1, nothing lit. Read `itemRunRowFor(item)` (from `scripts/lib/item-run-row-view.mjs`, imported in the page) on a fresh render of the sheet, and the DOM. *Observable:* the model's state is `ready` with one press, key `light`, labelled `ACKS-LIB.itemRun.press.light` ("Light"); the sheet draws one `button[data-press="light"]` for the item whose `aria-label` is that word; the Token HUD opened on the bearer's token draws a control whose `aria-label` is `ACKS-LIB.itemRun.hud.light` ("{item} · Light") for the item, ending with the Light word.
2. **Lit, a stack of one.** Use the item with the die at the top (lit on the world clock; `fuse.count` read off the card). *Observable:* the model's state is `lit` and its tag label is `ACKS-LIB.itemRun.strip.tag.lit` with the card's count; the row's `data-run-state` is `lit`, the tag's text is that label and its `data-tooltip-text` is `ACKS-LIB.itemRun.strip.tagTip.lit` with the same count; the model has no press and the sheet draws no button for the item; the HUD draws no control for the item and still draws the blank item's.
3. **Lit, a stack of two.** Raise the quantity to 2 while the fuse burns. *Observable:* the state is still `lit`, with the Light press back (model and sheet), and the HUD's control for the item is back.

Step 6, hand on (`lib-aura-swig.mjs`, beside the S9b-2 checks):

4. **The roll is recorded.** After the bearer's grog is copied onto another actor with its count null. *Observable:* the copy's `itemRun.activation.leftFrom` is `{by: "roll", formula, total}`, the formula the swig dice (`1d3`) and `total` a whole number equal to `left`; the recipient's sheet (GM seat, Inventory tab) draws the Swigs left box holding that count, its `data-tooltip-text` naming the total, the formula and the page; the first-bearer grog and the part-drunk copy hold `leftFrom` null.

Step 9, the Swigs left box (`lib-aura-swig.mjs`):

5. **An owner's box.** The Player opens the drinker's sheet (Inventory tab). *Observable:* the box for the grog is drawn (`input[data-acks-extras-run-left]`, `data-item-uuid` the grog's, wired by the sheet), labelled "Swigs left", holding 2, its tooltip the rolled one with total 2 and the formula.
6. **A hand's write.** Type 3 and dispatch a real `change` event on the input. *Observable:* the item holds `left` 3 and `leftFrom` exactly `{by: "hand"}` (the rolled provenance's formula and total did not linger), the box reads 3 and its tooltip is the typed one.
7. **An invalid entry.** Type -2, then 1.5. *Observable:* nothing is written (`left` 3, `leftFrom` `{by: "hand"}`) and the box is set back to 3.
8. **A blank box.** Clear it. *Observable:* `left` null and `leftFrom` null, the box empty, its tooltip the not-yet-rolled one with the page reference; the drinker's hit points are as they were.
9. **A seat below owner.** The GM lowers the Player's ownership of the drinker to Observer. *Observable:* the Player's `item.isOwner` is false and its sheet draws no box for the grog; the GM seat's sheet of the same drinker still does; the sheet's own write (`writeRunLeft`, called from the Player's page) is refused and writes nothing.
10. **The character sheet.** The Player's character sheet, Equipment tab. *Observable:* the box is drawn on the grog's gear row and no press is (that row hides presses); typing 2 writes `left` 2 by hand.

Step 10, the Judge's call (`lib-aura-swig.mjs`):

11. **A card that names no save.** The human drinker's grog with `saveKind` null, used by the GM seat. *Observable:* a `swig` card with `saveName` "" and no entry; the GM seat's page has two `itemRun.declare` buttons on the drinker's row, Passed (`data-declared` "true") and Failed ("false"), each with the subject and the entry key, and no Save; the Player's page has neither a declare button nor a Save; both read "No save is named for this. The Judge decides."
12. **A Player cannot declare.** The Player's `acksExtras.lib.itemRun.pressRoll` call with `declared: true` (the lib's call from that page: the card draws it no button), with the ids read off the GM seat's button. *Observable:* `{ok: false, reason: "judgeOnly"}`, no entry, hit points as they were.
13. **Failed.** The GM seat presses Failed. *Observable:* the entry is `applied`, `saved` false, `declared` true, with no `total` and no `target`, the presser the GM seat's user; one effect carries the condition's status as the mark, as a rolled failure writes it; the row reads Failed, the condition's name and `(` `ACKS-LIB.itemRun.card.declared` `)` on both seats, and the GM seat is drawn Undo and no declare button; a second declared press is refused `applied`. Undo: the entry reads `undone` and the condition record is gone.
14. **Passed.** A new card, the GM seat presses Passed with its die at the top. *Observable:* `saved` true, `declared` true, no `total` or `target`, `amount` within the success dice's faces, the hit points risen by exactly `amount`; the row reads Saved, the amount and the Judge's-call mark. Undo gives the hit points back.
15. **A card that names a save.** A new swig card with the save name restored. *Observable:* no declare button; the GM seat's `pressRoll` call with `declared: true` is refused `figure` and writes nothing.

### Teardown

`api.sweepTracked({only})` for the run's own products, as S9a and S9b-2 name them (the disposable bearer, recipient, hand-on copies, the cards the run's clients posted that name a fixture item or speak as a fixture); quote its result. The fixtures stay. Quantities, counts, provenance, drink flags and the Player's ownership are written at the next walk's start, not rolled back at the end.

### What a walker verifies (inferred, not read from a running world)

- Step 9's `leftFrom` equality rests on `writeRunLeft` writing the provenance through `ForcedReplacement`, so a roll's formula and total do not survive a hand's write; a failure there is a finding on that write.
- That an embedded item takes its ownership from its actor, so lowering the actor's level lowers the item's (the step reads `item.isOwner` on the Player's page and fails loudly where it did not change).
- That a `number` input keeps `-2` and `1.5` as typed text, so the entry reaches the parse and is refused there; and that the Equipment tab of the character sheet lists the human grog.
- That the lit tag's count equals the card's `fuse.count`, which holds while the world clock does not move between the light and the read.
- The stand-ins: the light is `item.use()` on the GM seat, not a click on the row's Light button or the HUD control (the presses walk drives those clicks for Raise and Use); the Judge's seat presses the card's own buttons, and a Player's refusal is the lib's call from that page.

### Not walked

A Light press from the sheet row or the HUD control (only their labels and presence), a Player's own seat lighting a fuse, a Judge's call on a burst card or an on-hit card whose save name is blank (the swig card is the one walked; the row model is shared), and a Player's seat seeing a lit tag on a body it only observes.

## S9d: the second light, the second GM seat

Offline: `tools/test-item-run-second.mjs`. The model is [MODEL.md](MODEL.md), "The aura reach and the item carrier" (the fuse item, "Per seat"). Walked by `tools/live/lib-aura-fuse.mjs` step 6c and `tools/live/lib-aura-swig.mjs` step 10b; written from the code and not yet run. Where: step 6c runs `Item#use` in each seat's page, as a hotbar macro calls it; step 10b, the Chat tab of a second GM seat.

### Fixtures

No fixture is new. Step 6c uses the S9a markers `lib/aura-fuse-bearer` with its `-token` and `lib/aura-fuse-item`, its quantity written to 1 and the Player seat given Owner of the bearer at the start. Step 10b uses `lib/aura-swig-grog-human` on `lib/aura-swig-human`, its `saveKind` written null as in step 10, and seats a third client: the world's Assistant Gamemaster user, found on the GM seat by its role (`CONST.USER_ROLES.ASSISTANT`, so no user name is set) and opened on `CAPTURE_PORT_GM2` (default 9485). The step is skipped where no such user exists, or where a client already holds it, since this walk drives no peer's seat.

### Steps

Step 6c, the second light (`lib-aura-fuse.mjs`):

1. **The first light.** The GM seat uses the item with its die at the top. *Observable:* the card's outcome is `lit` and the bearer holds one fuse record.
2. **A Player's second light.** The Player seat calls `item.use()` on the same item. *Observable:* the Player's window shows the warning `ACKS-LIB.itemRun.refused.noSpare`; the bearer still holds one fuse record; the GM's window showed its own error toast for the relayed refusal, once (the step takes that toast out of the close's error record by its exact text).
3. **The Judge's second light.** The GM seat calls `item.use()` with its die at the top. *Observable:* the GM's window shows the warning `ACKS-LIB.itemRun.warn.noSpare` naming the item, and a second fuse record is written on the bearer.

Step 10b, the second GM seat (`lib-aura-swig.mjs`):

4. **The seat.** *Observable:* the second seat is a GM and not the active GM, and the GM seat is still the active one.
5. **Drawn.** A swig card that names no save, posted by the GM seat. *Observable:* the second GM seat's page draws Passed and Failed on the drinker's row.
6. **Failed from the second seat.** *Observable:* the entry is `applied`, `saved` false, `declared` true, no `total` or `target`, its `presser` the Assistant Gamemaster user's id; the condition is written once; the row reads Failed with the Judge's-call mark on the second seat, which is drawn Undo and no declare button.
7. **Undo from the second seat.** *Observable:* the entry reads `undone` and the condition record is gone; the second seat logged no console error.

### Teardown

As S9c: `api.sweepTracked({only})` for the run's own products, its result quoted. Step 6c writes no new document but fuse records on the kept bearer, which the next `reset` clears; step 10b's seat is closed with the walk's others.

### What a walker verifies (inferred, not read from a running world)

- That `game.users.activeGM` is the Gamemaster and not the Assistant while both are seated (core picks the active GM; the step checks it and stops where it is not).
- That the relay reaches the primary GM's lead window through socketlib's `executeAsUser`, which the suite stands in for.
- That `item.use()` from the Player's page goes through the claimant to `useItem`, as the hotbar's does.

### Not walked

A Save press from a second GM seat (it takes the same relay), and a second window of the active GM's own user (it writes locally, as before).

## A template's axis and its page

The template sheet's axis labels carry the page the template's import recorded
(`templateCite`, API, "builder sheet").

### Fixtures

- Imported templates: `acks-extras.template` actors in the world's cookbook
  Actor packs, read in place. Opening a pack copy's sheet writes nothing.
- **Kept, `lib/b15-template-by-hand`**: a world `acks-extras.template` with two
  axes typed by hand, one of them `multi`, and no `cookbook` flag.

### Drive mechanics (learned live)

- `doc.sheet._prepareContext({})` on each pack template gives every axis's
  `tip` and every option's `unavailable` without rendering; a pass over all of
  them is a few seconds.
- No option is unavailable until another axis is pinned. Render the sheet, set
  a `select.acks-lib-template-pin` to an option, dispatch `change`, and look
  for an option whose text carries the `ACKS-LIB.template.unavailable` marking.
  Pinning a variant or a role axis on a two-axis template reaches one within a
  few templates. No multi axis with an unavailable option was found this way.

### Steps

1. Read every pack template's context. *Observable:* every axis's `tip` is the
   template's own `cookbook.cite`, trimmed.
2. Pin an axis until another axis lists an option marked unavailable.
   *Observable:* that axis's label hovers the template's page, and carries no
   `title`.
3. The hand-made template's sheet. *Observable:* no element in the axes
   section carries `data-tooltip-text`.

### Teardown

Close every template sheet the run opened. The hand-made template stays.
