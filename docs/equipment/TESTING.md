# Equipment — live-test recipe

Format per docs-doctrine: fixtures → steps → observable → teardown. Server and
driver mechanics are `C:\Proj\acks-rules\TEST_ENVIRONMENT.md`.

## Fixtures

- A disposable `character` actor.
- On it: a `weapon` whose name is that of a weapon row the world imported
  (the importer's weapons grid; the module ships none), an `armor`, and a
  plain `item` to serve as a container.
- A disposable `acks-extras.variation` Item for the variation path.
- **Kept, found by marker** (`tools/live/equipment.mjs` walks steps 2b–2e on
  it): `equipment/hands-probe`, a `character` carrying a "Long Bow"
  (missile only), a "Sword, Two-Handed", a "Dagger", a "Torches (6)" stack,
  a "Quill, writing" and a "Parchment". Each step brings it to shape first:
  every weapon sheathed with its hand flag cleared, any readied torch
  deleted and the stack back to six, the actor's own light flag cleared, and
  the actor out of every formation. The walk's party ("QA Hands Probe
  Party") is created and deleted by the run; the torch it readies is tracked
  and swept.

## Core drive mechanics (non-obvious, learned live)

- **The loadout effect is written by the primary GM window alone**
  (`enforce.mjs` `primaryResponder`), and a window still joining its seat's
  election answers false. A run that equips in its first seconds writes no
  effect and logs nothing: await lib's `primaryGMSettled()`
  (`scripts/lib/util.mjs`) before the first equip.
- **`annotateItem(item)` writes flags at the item's own root**, not under an
  `equipment` sub-object: read `item.flags["acks-extras"]` and expect
  the `profileKey` of a weapon a row names (no size, damage type, `handy` or
  `thrown`: those are read from the row), and a `gear` block
  with `slots`.
  Reading `getFlag(MODULE_ID, "equipment")` finds nothing and reads as a
  no-op.
- **Annotation is keyed on the item's NAME.** `weaponKey(item)` matches the
  name against the imported weapon rows; an item called "Test Weapon" annotates
  to nothing. Name the fixture after a row the world imported; with no weapons
  imported nothing annotates.
- **`drawItem(item)` / `sheatheItem(item)` take the ITEM alone.** Passing
  `(actor, item)` sets `system.equipped` on the actor object and silently
  changes nothing.
- **`freeHands` and `handCost` answer different questions and both are
  right.** Drawing a one-hand medium sword leaves `handsFree: 0` while
  `handsCommitted: 1` and `handsSpare: 1` — the sword's `gear.slots` include
  `bothHands`, so both hands are ON it and one is releasable. Assert against
  `getLoadout(actor)`, which names all four numbers, rather than against
  `freeHands` alone.
- **A container must DECLARE that it holds gear** before `isContainer` is true
  and anything can be stored in it — a plain sack is not a container until its
  `gear.holds` says so.
- **The container calls take the ACTOR first, and `contentsOf` takes an ID.**
  `canStore(actor, item, container)`, `storeIn(actor, item, container)`,
  `contentsOf(actor, containerId)`, `contentsWeight6(actor, containerId)`,
  `encumbranceDelta6(actor)`. Reading `contentsOf(container)` returns an empty
  list from a container that really does hold the item — a successful store
  then looks like a silent failure. The one exception is `takeOut(item)`,
  which takes the item alone: passed the actor first it finds no container
  on it and does nothing, silently.
- **`canPick` and `canBash` take the ACTOR, not the lock**: they ask whether
  the character has the ability, so they answer false for a GM probing a
  locked chest with nobody selected.
- **A shut lock blocks storing for everyone, the GM included** —
  `canStore` answers `{ok: false, reason: "locked"}`. That is deliberate: a
  lock that silently let the GM through would be decorative.
- **A fixture's string flag is an `add`, an `override` or a `custom`
  change.** All three grant (MODEL §3); a `multiply`, `upgrade` or
  `downgrade` on `flags.acks-extras.damageAttribute` is ignored, so Strength
  of Faith never fires and the damage roll looks unfixed. A boolean domain
  (`finesse`) fires on the key alone, whatever the type — which is why one
  half of a fixture can work while the other does not. Roll with
  `actor.makeAttackThrow({item: weapon, attackType: "melee", skipDialog: true})`
  and read the rows from the `acksLibPostAttackRoll` hook's outcome
  (`outcome.attackRoll`, `outcome.damageRoll`); the damage box renders only on
  a hit, so loop until one lands to read it on the card.
- **The shipped macros read the canvas selection**, not an actor argument.
  `macro.execute({actor})` runs without throwing and does nothing visible;
  place a token and control it first.

## Steps

1. `annotateItem(weapon)`.
   *Observable:* the flags above appear, matching the RAW profile for that
   weapon name; `classifyWeapon(weapon)` returns its key, damage, category and
   hand cost.
2. Draw and sheathe it.
   *Observable:* `system.equipped` flips both ways, and `getLoadout(actor)`
   moves `handsFree`/`handsCommitted`/`handsSpare` accordingly.
2b. Draw a bow (a `weapon` named "Long Bow", missile only) with nothing else
   in hand. *Observable:* `getLoadout(actor).weapons[0].wieldTwoHanded` is
   true and `handsUsed` is 2; `wearLocation` answers `bothHands`, so the
   character sheet lists it as the one row spanning both hands. Ready a torch
   and drop it on that row: *Observable:* the hand overflow is reported as
   3/2 naming both, and the torch comes back off — the off hand was never
   offered as empty.
2c. Ready from core's own stack: create "Torches (6)" from the system's
   equipment compendium and press its Ready control (the character sheet's
   or the system sheet's). *Observable:* a `weapon` named "Torch" appears,
   with its printed damage die, melee and thrown, `flags.acks-extras.light` true, and the stack
   reads one fewer. Press Ready on a plain `item` with "torch" nowhere in
   its name through the API (`prepareTorch(actor, item)`): *Observable:* a
   notice says it is not a torch stack, and nothing is created.
   `prepareTorch(actor, stack, {draw: true})` — what the stack's own Equip
   control and a drop on a hand place call: *Observable:* the Torch is
   created with `system.equipped` true and `getLoadout(actor).handsUsed` is
   1; with a bow already drawn the overflow notice names the torch and the
   torch comes back off, as for any weapon.
   A light burns in the hand that holds it: with the Torch in hand and a
   Dagger drawn (2 / 2), press the Torch row's Light control on the
   character sheet. *Observable:* the flame lights (a burning record with the
   actor's id, in the party's record when they are a member, else the actor's
   own `lights` flag), the badge still reads 2 / 2 with no clause, and
   `getLoadout(actor).lightsInHand[0].lit` is true. Sheathe the Torch by its
   row control: *Observable:* the badge reads 2 / 2 with "1 held for light"
   and the Torch row sits under Carried, still burning; douse it and the hand
   comes back. A torch lit from the stack with no Torch readied holds a hand
   of its own, member or not.
2d. The light refusal names held hands: with the character a formation's
   mapper (`toggleRole(formation, actor.id, "mapper", {override: true})`)
   and nothing drawn, light a torch from the sheet. *Observable:* the notice
   reads "no free hand … (2 held for mapping)" — the same clause the hands
   badge shows — rather than a bare refusal. (The kit is in a container for
   this line, or the clause is empty: see 2e.)
2e. The kit is listed at the hands. With the quill and parchment loose on
   the actor and the role taken: *Observable:* the character sheet's Main
   hand place lists the quill and the Off hand the parchment, each row's
   line reading *held for mapping*, each place at 1 / 1; the badge reads
   2 / 2 with no clause; `wearLocation` answers `mainHand` and `offHand`.
   Draw the bow by its row control: *Observable:* the overflow is resolved
   and the bow comes back off; sheathe it and the badge still reads 2 / 2
   beside the two kit rows. Taking the role with a weapon drawn and no
   override is refused with a notice naming the hands. Set the role down:
   *Observable:* both rows return to Carried and the badge reads 0 / 2.
2f. The load window: the weapon rows publish once the shelves' index read and
   the id load of the minted weapons and variations have landed (the
   `rowsPublication` marks of `tools/live/perf-leads.mjs` give the time after
   `ready`), and a draw or an attack in that window waits for them. Reload the seat (`location.reload()`), and from the first poll that
   sees `game.ready` — before `acksExtras.lib.tables.hasDoc("weapons")` is
   true — press the Draw control on a two-handed weapon's row on the
   Equipment tab, and roll an attack from the sheet with a weapon the
   character is not proficient in under the strict enforcement of 3.
   *Observable:* the draw's write lands only after the `weapons` document is
   registered, `getLoadout(actor).weapons[0].wieldTwoHanded` is true,
   `handsUsed` is 2 and `wearLocation` answers `bothHands` (the same as 2b,
   long after load); the attack's card carries the Non-proficient row, as in 3d.
   Log the order of the first `hasDoc` read and the write to see the wait. In a
   world with no weapons imported the draw still lands, after the weapon read,
   with `weapons` unregistered and no figure invented. `equipment`
   (`tools/live/equipment.mjs`, step 2b) is the post-load half; the window half
   is by hand until a walk drives the reload.
2g. A sheet opened in the load window redraws when the rows land. Reload the
   seat (`location.reload()`) and from the first poll that sees `game.ready`,
   with `hasDoc("weapons")` still false, open a character sheet with a weapon
   carried and a weapon item's sheet, and read a weapon pill and the
   proficiency answer on each (the Equipment tab's weapon rows and the
   proficiency strip; the item sheet's snapshot). Do not reopen, touch or
   re-render either. *Observable:* once `hasDoc("weapons")` turns true, within
   about a second both windows redraw by themselves (a render counter on each
   `app.render`, or the DOM node replaced) and the pill and the proficiency
   answer now read as they do long after load, where they read the undecided
   state before. A sheet closed before the rows land is not drawn: its
   `rendered` stays false and no render fires on it. A world with no weapons
   imported publishes nothing, so nothing redraws.
3. Proficiency enforcement: set the enforcement setting to its strict mode and
   attack with a weapon the character is not proficient in.
   *Observable:* the violation is reported, and the setting genuinely gates it
   — flip the setting off and the same attack passes.
3b. The shield and its style: on a character trained in the single style only
   (`flags.acks-extras.styles` = `single`), draw a sword and a shield.
   *Observable:* `getLoadout(actor).shieldStyled` is false with the
   `shieldNoStyle` advisory; the managed loadout effect carries
   `system.ac.mod` at minus the shield's AC, and `system.ac.value` reads
   as it did without the shield. Add `weaponShield` to the styles flag:
   the advisory and the change go, and the value climbs by the shield's AC.
   Add a Specialization marker (`styleProficient` = `weaponShield:spec`):
   nothing more, because the marker carries no figure (3c carries it). The
   same character with the sword alone stays one-handed
   (`wieldTwoHanded` false, `activeStyle` single); add `twoHanded` to the
   flag and the auto grip widens.
3c. A pick made after the kit is drawn (`tools/live/typed-modifiers.mjs`
   walks 3c and 3e; its header names the fixtures): draw the sword and the shield first,
   then give the character the IMPORTED Fighting Style Specialization (from
   the importer's library, imported with the rulebook after this release, so
   its copy carries five `specializedStyle` rows; a hand-made one carries
   none) and tick *Weapon & Shield* on its Mechanics tab — the ability sheet's
   own checkbox, a real click, not a flag write. *Observable:* with no equip
   toggle and no reload, the managed loadout effect gains one `system.ac.mod`
   part named for the proficiency, at the figure the page's bonus table prints,
   and `system.ac.value` climbs; the AC tooltip names the proficiency. Sheathe
   the shield (single style): the part leaves, and no initiative part arrives,
   because the pick is Weapon & Shield. Untick the pick and the value falls
   back. Read the actor from `fromUuid` after each, not the open sheet's
   document.
3e. Imported style and helmet figures, on the kept fixture
   `equipment/style-figures` (a `character` trained in the dual style, two
   daggers and a "Heavy Helmet" armour item; build it by marker when absent),
   with the rulebook's tables imported and `overlayEnclosingHelm` on. Assert
   at the start that both daggers are drawn and the helmet worn.
   *Observable:* the loadout effect carries a `system.attack.mod.melee` part
   labelled two-weapon fighting at
   `acksExtras.lib.tables.getDoc("equipment").tables.dualWeaponStyle.attack`,
   and a `system.surprise.avoidsurprise` part labelled an enclosing helmet at
   `heavyHelm.surprise`; `api.equipment.HELM_MODIFIERS` returns the three
   `heavyHelm` figures. In the Ruledata Browser (GM seat), override
   `dualWeaponStyle` with a different invented number: after the next loadout
   sync the part carries it. Clear the override: it returns. On a world with
   no rulebook tables imported, neither part exists and every
   `HELM_MODIFIERS` figure is null. From a Player seat that owns the fixture,
   open the sheet: the same two parts show, and the Ruledata Browser offers no
   override. Teardown: clear any override left; the fixture stays.
3d. The penalty is named: with proficiency enforcement `on`, attack from the
   character sheet with a weapon the character is not proficient in.
   *Observable:* the system's attack dialog and its card carry a row labelled
   **Non-proficient**, apart from the weapon's own row, which carries only the
   weapon's bonus; `attackThrowRows(actor, item, "melee")`
   (`scripts/equipment/attack-mods.mjs`) returns that one row. Roll the same
   weapon from the item sheet's melee row while the loadout holds it in both
   hands: the dialog opens on the two-handed die (the system's alternate
   damage mode first).
3e. Training an imported proficiency states (`tools/live/equipment-ability-training.mjs`,
   GM seat). Fixture `equipment/ability-training`: a character whose training
   effect declares one weapon class (`weaponProf` = `axe`), an equipped sword,
   a Strength above average, and a weapon-proficiency ability as the ability
   sheet writes one (`flags.acks-extras.extras`: category `weaponProficiency`,
   picks set by the walk); each run brings it to that shape first. With
   enforcement `on` and a pick covering swords: *Observable:* the swords pill
   is lit, `getLoadout(actor).nonProficientUse` is false, and an attack through
   the system's own `actor.makeAttackThrow({item, attackType: "melee",
   skipDialog: true})` carries no **Non-proficient** row in
   `outcome.result.attack.modifiers` or on its card. Move the pick to Bows & Crossbows: the
   pill goes dark and the same attack carries the row. Put it back: the row is
   gone. Assert presence only, never the row's size. Teardown: the walk sweeps
   its attack cards by id and restores the enforcement setting; the fixture
   stays.
4. Containers: declare capacity on the sack, `storeIn` the weapon, then
   `takeOut`.
   *Observable:* `contentsOf(sack)` lists it, `encumbranceDelta6` changes, and
   `overCapacity` fires when the declared capacity is exceeded.
4b. Take out from the sheet, not the API: open the character's Inventory tab and
   click the take-out control (`a.acks-equipment-takeout`) on a stowed row.
   *Observable:* the row leaves the container's bucket and reappears in core's
   type list for its type, `containedIn` is gone, and no wear slot was asked
   for. Lock the container and re-open the tab as a player seat: the bucket
   shows the locked hint and no rows, so there is no control to click.
4c. Use gear that is still stowed: with a weapon, a slotted cloak, a shield and
   a lantern all inside one container, click Draw on the weapon's row, Wear on
   the cloak's, and core's own equip toggle on the shield's.
   *Observable:* each item leaves the bucket and appears under Worn & Wielded in
   **one** `updateItem` firing — count them on a hook, since the whole point is
   that the containment is patched into the same write — with `containedIn`
   gone and `getLoadout(actor)` naming the item. The lantern's light control and
   the shield's strap control are absent while stowed and present once loose
   (check both halves; absent alone also describes a control that never renders,
   and the strap needs `overlayShieldVariants` on to appear at all).
   *Regressions to re-check in the same pass:* `storeIn` on an **equipped**
   weapon still unequips and stows it; an unrelated write to a stowed item (a
   rename) leaves it stowed; and writing an EMPTY `gear.wornAt` — taking a thing
   off — does not take it out of the container.
4d. The harness, by weight: create the harness from the system's compendium
   and annotate it — `reliefOf(item)` reads the figure its description states
   and the Construction tab shows it under **Secures** — then wear it on the
   belt beside a dagger and three small items, with light armour or none.
   *Observable:* `encumbranceDelta6` relieves the dagger and the small items
   up to that figure, and a two-handed sword beside them is not relieved;
   over heavy armour the relief is 0; clear **Secures** and the relief is 0.
   The lib's `carriedWeight6(actor)` is the full mass regardless, and
   `borneWeight6(actor)` agrees with it except for clothing, which is free to
   bear.
5. Locks: `setLocked(container, true)`, then `pickLock` and `bashOpen`.
   *Observable:* each reports its throw before rolling; a locked container's
   contents are not readable through `canSeeInside`.
6. Variations: apply the variation item to the weapon via `variations`.
   *Observable:* the named bonus lands on the item and is visible on its
   sheet; removing the variation removes it. With the pencil armed, drag it from the first
   weapon's sheet onto a second weapon's sheet (a variation already inside an
   item is moved, not copied). *Observable:* the second weapon carries the bonus and the first is back at
   its own bare figures.
7. Item loss (JJ p. 398), on a GM seat with the Judges Journal connected. The
   fixture is a disposable `character` with a wooden shield in hand, a light
   item, a heavy armour (marker `equipment/item-loss-armour`) and a weapon;
   build the armour when no document carries the marker. Walk it five ways:
   - **Imported.** Import the `equipment` tables, turn on **Overlay: item loss
     from damage (JJ)** (Settings tab → Game Settings → Configure Settings →
     ACKS Extras), then run **Compendium tab → ACKS Extras Macros → Item Loss
     from Damage** with the token controlled. *Observable:* the dialog offers the
     vocabulary's damage types (Electrical, never Electric); the confirm card
     lists destroyed, damaged and unplaced items, each figure with a tooltip
     naming the page; `api.equipment.ITEM_LOSS_FIGURES` has six numbers and
     `ITEM_LOSS_MATERIALS` twelve rows.
   - **A light item destroyed.** Apply. *Observable:* the light item's sheet,
     Durability tab, reads Destroyed (its band is struck through), and the
     Item loss fact reads "Destroyed outright".
   - **A light item reached with too little budget.** Give the armour no
     scavenged condition, then hit so the budget left when a light item is
     reached is smaller than its weight (a light item of the weight just over
     the budget, ahead of it in the order). Apply. *Observable:* the card lists
     it under Marred with "(no effect)", the budget ends there (nothing after it
     is listed), and its sheet is unchanged (no Destroyed mark, same weight).
   - **A heavy item damaged.** Hit hard enough that the heavy armour takes a full
     stone. Apply. *Observable:* its Durability tab shows AC now-of-full lower
     by the imported AC per full stone and the condition reads Damaged; hover
     the AC figure: the tooltip names the full figure and "Item loss" with the
     page. A second loss adds to the same figure. A hit that leaves the armour
     under one full stone lists it "(no effect)" and the armour is unchanged.
   - **Item loss survives a scavenged write.** On the damaged armour, open the
     Construction tab and roll, then pick, then clear a scavenged condition.
     *Observable:* after each the AC line still carries the item-loss points
     (now-of-full, and an "Item loss" clause in the tooltip beside the
     "Scavenged condition" clause); clearing the condition alone does not
     repair them.
   - **Restore lost AC.** On the damaged armour (marker
     `equipment/item-loss-armour`, with the scavenged condition still on it),
     open its sheet as a GM, arm the pencil, Durability tab. *Observable:* a
     *Restore lost AC* button sits beside *Mark destroyed*, its tooltip names the
     lost count, and it has an `aria-label` and no `title`. Unarmed, as a
     player seat that owns the armour, and with Preview as player on, the button
     is absent. Press it and choose Cancel (then press it again and close the
     window): the AC line and the Item loss clause are unchanged. Press it and
     choose Restore: *Observable:* the AC line reads now-of-full with the loss
     gone, the tooltip has no "Item loss" clause, the scavenged clause stays, the
     button disappears, and `item.getFlag("acks-extras", "itemLossAc")` is
     undefined. The same armour with no loss never shows the button. This is
     also how a loss fixture is reset.
   - **A second loss.** With the light item from the first case still marked
     destroyed, apply another loss to the same character. *Observable:* the
     card does not list the destroyed item again, and what it held (in a
     destroyed container) is still planned at the container's position. A
     stack of several units is planned at its whole weight.
   - **Absent.** Unregister the tables (or use a world that never imported):
     *Observable:* the macro opens no window, `planItemLoss` answers
     `ready: false`, and the Durability tab's Item loss fact value and the
     Materials note are blank.
   - **The setting off.** *Observable:* the macro warns that the overlay is off,
     `applyItemLoss` refuses, and the Durability tab has no Item loss fact.
   An override set in the Ruledata Browser on `equipment.itemLoss` wins and
   reverts like `heavyHelm`'s (step 4's mechanics).
8. Training: the pills are read and edited on the Stats tab, not the
   Inventory — the render is walked in `docs/character-sheet/TESTING.md`
   under "Training on Stats". What a grant does to equipment is steps 3 and
   3b above: grant training the way a class apply does — an Active Effect
   whose changes set `flags.acks-extras.weaponProf` (CSV),
   `.armourProficiency` (category) and `.styleProficient` (CSV) — and the
   attack that reported `weaponNotProficient`, or the loadout that reported
   `shieldNoStyle`, reports neither afterwards.
9. Every shipped macro compiles.
   *Observable:* each `macro.command` parses when compiled as an **async**
   function. Compiling as a plain `Function`, or with Foundry's injected
   parameter names bound, reports syntax errors that belong to the harness.

## The item sheet

### Fixtures

- A disposable `character`; on it a `weapon` ("Battle Axe", melee, bonus 1),
  an `armor` ("Chainmail"), an `item` "Backpack", an `item` "Torch" with
  `system.quantity` 3, an `item` "Flask of Oil", a `money` "Gold Pieces".
- A WORLD `item` "Crowbar" (no actor) and a disposable Scene.
- **Kept, steps 18 to 25** (`tools/live/equipment-weapon-quantity.mjs` walks them, every name invented): `equipment/s11-holder`, a `character` every seat owns; `equipment/s11-place`, an `acks-extras.location` that holds goods and has a market; `equipment/s11-monster`, a `monster`. Every row they carry has `flags.world.fixtureItem` set to `equipment/s11`, and a step's shape deletes the tagged rows by id and writes the baseline again: on the holder a spear stack of 3, a single spear, a suit of armour holding 2, a spear stack of 4 to stash, a spear stack of 3 to sell, and a pack holding a stack of 3 and a single rope; on the monster a sack of 3 and a rope of 1. Asserting the baseline is each step's first check.

### Drive mechanics (non-obvious, learned live)

- **The band lives in `.window-header`.** Query the name input under the
  header, not the content; the part element is moved there on every render.
- **Sibling changes re-render the open sheet** (`_onFirstRender` hooks). A
  store/take-out or a new ability on the actor must show without closing the
  sheet; if it does not, the hooks are detached or the debounce never fired.
- **Foundry's `editImage` action accepts only an `<img>` target**; the rail's
  art cell is `data-action="changeArt"` and opens the FilePicker itself.
- **Drops, when no pointer can drag:** the zones call `storeIn(actor, item,
  container)`, `disguiseItem(item, {name,img,cost,description,damage,ac})`,
  `bindScene(item, scene)` and `setContainerRecord(item, {keys})` — exercise
  those, and say the drag itself was not driven.
- **A scripted `.blur()` does not save ProseMirror.** Call the element's own
  `.save()`; a real click on its save control is the pointer path.
- **A lock row's Roll button is ABSENT from the Rolls tab** until the actor
  carries a Lockpicking / Dungeon Bashing ability item (`canPick`/`canBash`);
  the same roll PINNED to the art renders as a disabled cell, since the rail
  never changes height.
- **The Appearance tab is bootstrapped from Details → Options**: the Judge's
  "Magical" and "Can be disguised" switches live there, because the tab they
  add cannot be the only door to the flags that gate it.
- **`splitOne` / `restack`** are `item-sheet/stack.mjs`; the split item
  carries `flags.acks-extras.splitFrom`.
- **The coin's band, its rate and its weight in a load** are walked in
  docs/lib/TESTING.md, "Coin: one stack, moved and never copied", steps 1
  and 2. Annotate's half is here: give a `money` item a description that
  states a count of coins to a stone, run `api.equipment.annotateItem(item)`,
  and read `flags.acks-extras.gear.perStone`; run it again with a rate typed
  on the sheet and the typed rate stands.
- **Annotate has two surfaces that sweep coin, and each is driven as itself.**
  The sheet's is the wand in the stowed section's title
  (`.acks-equipment-stowed .acks-equipment-wear__title`, the anchor around
  `.fa-wand-magic-sparkles`), on the system sheet's inventory tab and on this
  module's equipment tab. The macro's is the pack document "Annotate
  equipment RAW profiles"; the dev install's compiled pack is only as new as
  its last build, so run the committed source instead: a tracked world
  `Macro` whose `command` is the `command` of
  `packs/_source/macros/annotate-equipment-raw-profiles.json`, executed with
  no token selected so that it sweeps the world's items.
- **Roll automation is a world setting read at `setup`.** Turning it off takes
  a page reload to act, and so does turning it back on. Read the value first
  and restore it.
- **A stack's count controls (steps 18 to 25), by surface and handler.**
  - *Character sheet's Equipment tab.* Open the module's own sheet, as
    `equipment.mjs` does: `new acksExtras.characterSheet.Sheet({document: actor})`
    with `tabGroups.primary = "equipment"`. `actor.sheet` is not shown to be that
    class. A row is `.acks-extras-frame__gear[data-item-id]`. Its count is
    `.acks-extras-frame__gear-name .acks-nums`, tipped through
    `data-tooltip-text`. Its state buttons are `toggleEquip` and `divideStack`,
    and carry `data-tooltip` and the same text as `aria-label`. `divideStack`
    is `#onDivideStack`, which opens `promptDivide` (`lib/stack-prompt.mjs`), a
    `DialogV2.prompt`: `input[name="count"]` (min 1, max the count less one,
    default half rounded down) and `button[data-action="ok"]`.
  - *A row in use of more than one.* An equip divides, so a drawn row of 3 is
    made by drawing a stack and then typing the drawn row's Quantity (a write
    that does not touch `equipped`, which is what the item sheet's field does);
    creating a row with `equipped` already set is not the path under test.
  - *Item sheet.* The field is `input[name="system.quantity"]` and is the first
    of the fields after the rule titled Record, on the Details tab. The title
    band's `input[name="acksBandQty"]` exists only above one. The pencil is
    `[data-action="edit"]`. Type with a `change` event and read the document.
  - *Stash.* The place sheet's Storage tab holds `[data-action="depositHere"]`,
    which opens a `DialogV2.prompt` carrying `.acks-location-stash-dialog`. On
    a GM seat it opens on a chooser of every character the seat owns, with the
    first selected: set `select[name="source"]` and dispatch `change` before
    ticking `input[name="pick_<id>"]` and typing `input[name="qty_<id>"]`. A
    row's count is `.acks-location-pick-qty`. The stored row is a new document
    on the place: `acksExtras.lib.storage.storedItems(place, {ownerUuid})`.
  - *Take back.* On the place sheet it is `.acks-location-row[data-item-id]`
    with `input[data-pick="qty-<id>"]` and `[data-action="retrieveRow"]`
    (`#onRetrieveRow` reads the input's value; a blank one takes the whole
    stack). The character sheet's injected Storage tab uses the same input with
    `data-acksl-action="retrieve"`, and the storage manager
    (`openStorageManager(place)`) uses `input[data-quantity-for="<id>"]`.
  - *Sale.* The Trade tab's `openSell` needs a trader picked, so the dialog is
    built as `window-contract.mjs` builds it:
    `new SellDialog({location, seller, item}).render({force: true})` from
    `scripts/markets/apps/sell-dialog.mjs`. Its root is the form; the field is
    `input[name="qty"]` (type `hidden` for a row in use) and the button is
    `button[type="submit"]`. A GM seat sells locally and is not asked for
    reach by the sale itself. The sale needs a market on the place
    (`system.market` written from `emptyMarket()`, then `marketClassOverride`)
    and the importer's price tables: before its first step the walk probes
    `salePlan`, `availabilityFor` and `awayFromMarket` (asked as the Judge's
    seat asks it), and stops blocked where they read as missing or refuse. The coin it pays and the cards it posts
    are made by the run's own client, caught by a `createChatMessage` hook
    filtered to the seat's own user, tracked by id and swept with
    `sweepTracked({only})`.
  - *Follower Card.* `new acksExtras.lib.followerCard.Sheet({document: actor})`;
    the wear control is `[data-action="fcToggleEquip"][data-item-id]`, tipped
    through `data-tooltip-text` and carrying `aria-label`.
  - *Monster Inventory.* It lists `item` rows only; core's lists keep weapons
    and armour apart. A count is `.acksm-inv-meta [data-tooltip-text]`.

### Steps

1. Open each fixture's sheet. *Observable:* no console error; weapon/armour
   show Rolls · Durability · Effects · Details; Backpack, Torch, Flask, coin
   are SIMPLE (no tab strip, a Details button); the band holds the name, Value
   and St; the left rail shows the type glyph and the slot cell.
2. Press the pencil (editor rail, first cell). *Observable:* until then the
   band's inputs, every Details field and the construction controls are
   disabled and a drop only warns, and a real hover on the band's name (the
   `computer` hover, not a dispatched event: what is under test is that the
   browser delivers pointer events to a disabled control) shows the pencil
   hint, while a field with its own tooltip keeps it; armed, the cell's `aria-pressed` is true
   and the description editor is open. Then edit the name; type `1` in St;
   type `12` in Value. *Observable:*
   `item.name`, `system.weight6 === 6`, `system.cost === 12` and the Details
   ledger's listed line reads 12; on a silvered or masterwork item the write
   lands on the pristine layer's cost, `system.cost` is recomputed from it,
   and the worth the layers make of it reads beside the field. Set the value mode to Unknown in Details:
   the band's field gives way to the *Unknown* reading. Close button closes;
   dragging the band's empty area moves the window and clicking into the
   name does not.
2a. Construction (Details, armed), on the axe. *Observable:* Base type,
   Weapon type, Class and Size are selects, Auto first and naming the guess,
   and Class lists the character sheet's six classes in its order, bows and
   crossbows as the one *Bows & Crossbows* (a weapon row the lists place only by
   its sub-header, an arbalest-kind row, reads that class in Auto). Pick Class
   *Bows & Crossbows* (one option, the printed category) →
   `flags.acks-extras.category === "bowCrossbow"` and `classifyWeapon(item).cat`
   reads it; Auto clears the flag. With ammo tracking on and a quiver of arrows
   and a case of bolts carried, a crossbow's attack spends a bolt and a bow's an
   arrow, never the other's (the category holds both; the ammunition is read from
   the weapon's name). Grips: both chips dashed, since the
   axe offers either; click *Two-handed* → `grips === "1h"` (One-handed
   solid, Two-handed ghost); click *Two-handed* again → `versatile`, both
   solid; click *One-handed* → `2h`; click *Two-handed* → both off, the flag
   gone, both dashed again. Qualities: one chip for *Melee*, one for
   *Missile* and one per key of the system's `special` field, each lit from
   its field; click *Slow* → `system.special.slow` true; click again → false.
   Other tags: type a word, Enter → `system.customTags` gains it; its ×
   removes it. Worn at: every `WEAR_SLOT_ORDER` place in the rail's order,
   Main Hand / Off Hand / Both Hands solid and locked (tooltip says why), no
   other lit; click *Belt* → `gear.slots` holds the three hands and `belt`;
   *Auto* → the key is gone. On the Chainmail: *Body* dashed; click it →
   declared `["body"]`; click it off → `gear.slots` is `[]` and the note
   reads carried; *Auto* → dashed again.
3. Rolls: pin a row, click Roll. *Observable:* `flags.acks-extras.pins`
   updates; core's attack dialog/card appears.
4. Editor rail: the armed sheet's description editor (save →
   `system.description`); *Done editing* disables the fields again, and a
   sheet closed and reopened is locked; art (FilePicker); ownership only on
   the world item.
5. Right rail: EQP toggles `system.equipped`; PIN toggles `system.favorite`.
   Torch: `splitOne` → a worn qty-1 split with `splitFrom`, stack reads 2;
   `restack` → split gone, stack reads 3.
6. Container: Details → Holds other items (`gear.holds` true, Contents tab
   appears), capacity 4, tick Weapons + Tools, type a refusal. Store the axe
   (row appears in place); `canStore` on the Flask → `{ok:false,
   reason:"refused", message}` and `storeIn` warns with it; take-out clears
   `containedIn` in place.
7. Lock: Durability → Locked; LOCK cell and "The Lock" group appear; add a
   Lockpicking ability to the actor → the Pick Roll button appears without
   reopening; a pick modifier and quality write to the container record.
8. Effects (the Add Effect half is `tools/live/equipment-add-effect.mjs`, GM
   seat, fixture `equipment/add-effect-item`: a world item with nothing that
   earns a tab, cleared of effects at the walk's start): on the Effects tab
   and, on a SIMPLE fixture, in the footer beside
   Details, one Add Effect control shows while the sheet is locked (no
   Add Light beside it). It opens a choice, Blank Effect or Magic Light.
   *Observable:* Blank creates one transferred ActiveEffect with no change and
   opens its config sheet; Magic Light creates one named "Magic light" with
   three `upgrade` changes keyed `flags.acks-extras.magicLight.daylight`,
   `.bright` and `.dim`, values empty, and opens its sheet (after the simple view's first
   effect the sheet re-renders tabbed, so poll for the config sheet); closing
   the choice (its header button, or Escape) creates nothing, and the tab
   strip appears once the item has an effect.
   *A magic light's tag and toggle* (fixture `formation/magic-light-item` and
   its recipe's seats, docs/formation/TESTING.md, "A magic light"; an item no
   actor carries, such as the world item above, keeps the "Equipped" tag and
   has no toggle): with the
   item worn, or loose when it cannot be worn, the Magic Light row's tag reads
   Shining with a tooltip saying why, and a Shutter button stands beside it for
   a seat that owns the effect. Press it as the Player: the tag reads
   Shuttered and the button reads Open, and `flags.acks-extras.lightShutter` is
   true on the effect. Store the item in a container: the tag reads Stowed with
   the container named, and the sheet redraws without a reload. The Observer
   seat sees the tag and no button. The button works while the sheet is locked.
   Walked in `tools/live/formation-magic-light.mjs`, sections 1 and 4.
   `api.track` each effect made, read from `item.effects` at once. Set
   `markets {magic:true, identified:"none"}` → Appearance tab; the three
   steps write `identified`; the Aura select writes `markets.aura` and rings
   the art. Tick Can be disguised, disguise with the Crowbar → renamed,
   Masked chip, striped body; Preview As Player / Judge view; Remove restores.
9. Player seat: at `identified:"none"` the Effects tab reads Unidentified, no
   aura, no Appearance tab; at `partial` the aura shows.
10. Named: overlay on → Make named; true name + ladder `hit,damage` +
    unlocked 1 → `system.bonus` rises by one; Un-name restores. Then lower
    unlocked to 0, and reorder the ladder, from the GM tab. *Observable:*
    the weapon's bonus and damage return to the base captured at naming. With
    the weapon wielded, raise the wielder's level by three in one update.
    *Observable:* three rungs unlock at once (capped at the ladder's end);
    lower the level by one and nothing unlocks.
11. Chart: bind the scene → Chart tab and band chip; Update From Exploration
    captures or warns "nothing explored"; Unbind removes the tab.
12. Both seats, both looks. Dark seat: no near-white ground among the
    sheet's elements. `core` look: the window still HAS a ground —
    `getComputedStyle(app.element).backgroundColor` reads Foundry's own,
    never `rgba(0, 0, 0, 0)`.
13. Close the sheet. *Observable:* `Hooks.events.updateItem.length` returns
    to its pre-open count (the sibling watch detached).
14. Layered fields and the two-handed figure. Fixtures: three world weapons
    named Sword at 1d6, and the library's `masterwork.weaponDamage` variation
    (imported, or made by hand; read its `deltas.damage` as D first). Give one
    the damage tier
    (`api.equipment.setMasterwork(item, "weaponToDamage")`) and type another's
    damage to 1d10. *Observable:* the first's Rolls tab lists one melee row, at
    `1d6` plus D with the grip one-handed and at `1d8` plus D with it
    two-handed (`classifyWeapon(item).damage2h` carries D); the 1d10 Sword
    lists one row at its own die in either grip. Silver the third (Details → Silver), press the pencil, type `1d8`
    in Record → Damage with real keys and leave the field, then apply the
    damage tier. *Observable:* damage reads `1d8` plus D (it read `1d6` before
    the fix). Type `1d10` plus D, then clear masterwork and silver.
    *Observable:* the snapshot reads `1d10` after the typing, damage reads
    `1d10` after each clear, and `flags.acks-extras.pristine` is gone after the
    last. With the library variation absent, the tier stamps nothing, the
    Details ledger lists the layer with a blank figure and no tooltip; with it present the ledger line's tooltip names the
    document and its page, or *Set by hand* on a hand-made one. The
    importer's library notices stack over the top of a sheet at load; move the
    sheet below them before clicking the pencil.
15. A typed guess holds, and an empty one is no guess. On a disposable
    character holding a weapon with an unrevealed `named` record and one other
    item, open the weapon's sheet and press Speak it with the box empty.
    *Observable:* a warning, no write and no `guesses` entry. Arm
    `updateItem` and `renderAcksItemSheet` counters and type a wrong name with
    a `change`. *Observable:* no write and no render. Rename the other item.
    *Observable:* the sibling watch redraws the sheet and the typed name is
    still in the box. Press Speak it. *Observable:* `guesses` holds the
    character's level under its id and the box comes back empty.
16. A field rendered from the record holds what was typed, and only that.
    Same fixtures; tell the two items apart by `type`, since
    `createEmbeddedDocuments` returned them in a different order from the one
    passed. Write a new `givenName` to the record from a script. *Observable:*
    the untouched Rename box shows it. Type a name there, then rename the
    other item and write the record again. *Observable:* no write or render
    from the typing, and the typed name survives both redraws. Press Rename.
    *Observable:* the item takes the name; a later record write shows in the
    box. With the pencil on, type a true name, a ladder holding one known
    word and one that is not, and a different unlocked count; rename the other
    item. *Observable:* all three survive. Press Save. *Observable:* the
    record holds the true name, the known word alone and the count, and the
    redraw shows the stored ladder rather than the typed one; a later
    `trueName` write shows in its box.
17. **The scavenged condition reads the imported grid alone.** With no
    condition table imported, open the Battle Axe's Construction tab.
    *Observable:* the condition picker offers Pristine alone, the roll button
    is disabled with the page as its tooltip, and
    `api.equipment.scavengeItem(item)` returns null with no notice and the item
    unchanged. Import the equipment tables (or set the condition rows in
    `Settings tab → Game Settings → ACKS II — Extras → Imported Rules
    Tables`). *Observable:* the picker lists the imported rows, hovering it
    names the page the importer read (or says the rows were set by hand in
    the Ruledata Browser), and a pick writes that row's mechanics onto the
    item. Clear the condition before the next step.
18. **A weapon's or armour's Quantity on its item sheet.** On `equipment/s11-holder`
    (steps 18 to 25 are walked by `tools/live/equipment-weapon-quantity.mjs`),
    open the single spear's sheet on its Details tab. *Observable:* the first field
    under Record is Quantity, reading 1, a whole-number field from 0, its label
    tipped with the band's string, disabled, and the title band shows no count. Press the
    pencil: the field is enabled and the pencil reads pressed. Type 3. *Observable:*
    `system.quantity` is 3 and the title band shows 3. Press the pencil again.
    *Observable:* the field is disabled and still 3. Open the suit of armour's
    sheet. *Observable:* Quantity is first, reads 2, with the band showing 2 and the
    field disabled; armed and typed 5, the document and the band read 5.
19. **The Equipment tab's count, Divide and Draw** (character sheet → Equipment
    tab, on the spear stack of 3 and the armour holding 2). *Observable:* the
    spear row reads ×3 and its tooltip is "3 in the stack: the item's Quantity.";
    it offers Divide; Draw's tooltip and `aria-label` read "Draw one (equip). The
    stack keeps 2."; no state button on the row lacks an `aria-label`. The armour
    row reads ×2, offers Divide, and Equip reads "Equip one. The stack keeps 1.".
    Press Divide on the spear row and type 1. *Observable:* the prompt offers 1 to 2,
    and two resting rows stand, 1 and 2, the whole still 3. Press Draw on the 2.
    *Observable:* exactly one drawn row holds 1, the row pressed, and the resting
    rows hold 2 between them. The drawn row offers no Divide and no ×n, and its
    control reads Sheathe. Type the drawn row's Quantity to 3. *Observable:* it
    reads ×3 with the tooltip and is still offered no Divide. Put it back to 1 and
    press Sheathe. *Observable:* no drawn row, the three are all there, and there
    are fewer rows than while it was drawn.
20. **Stash part of a stack, then take back 2 of 3** (the stack of 4, the place
    holding goods). From the place sheet's Storage tab press Leave something here.
    *Observable:* the picker lists the stack as ×4 with the count's tooltip and a
    how-many box whose maximum is 4. Stash 3. *Observable:* the holder keeps a
    resting row of 1 and the place stores a row of 3. The place sheet's Storage tab
    (Actors sidebar tab → the place → Storage tab) reads ×3 with the tooltip, a
    take field with maximum 3 named by its prompt, and a take control; the
    storage manager lists the same row ×3 with the same tooltip and a take
    field. Type 2 in the take field and press the take control. *Observable:* the
    holder holds one resting row of 3, the 2 having folded into the row it kept, and the place
    stores 1, which reads no count.
21. **A row in use is offered no count control.** Draw a stack of spears and type the
    drawn row's Quantity to 3, and wear the suit of armour and type its Quantity
    to 3. *Observable:* on the Equipment tab each reads ×3 and neither offers
    Divide. The stash picker lists the drawn row ×3 with no how-many box. A drawn
    row stored at the place reads ×3 on the place sheet's Storage tab and in the
    storage manager, and offers neither a take field. The sale dialog for the
    drawn row holds its quantity as a hidden field of 1.
22. **The Follower Card's wear control.** Open the card on the holder. *Observable:*
    the spear stack of 3's wear control says it wears one and the stack keeps 2,
    carries that text as its `aria-label`, and its row reads ×3; the single
    spear's keeps the plain carried text.
23. **Contents and Inventory print a count only above one.** Open the pack's Contents tab.
    *Observable:* the stored spear stack reads ×3 with the tooltip and the single
    rope reads no count. Open the monster's Inventory tab (Actors sidebar tab →
    the monster → Inventory tab). *Observable:* the sack of 3 reads ×3 with the
    tooltip and the rope of 1 reads no count.
24. **The Player seat.** As the Player, open the module's character sheet on the
    holder's Equipment tab. *Observable:* the spear stack reads ×3 with its tooltip,
    offers Divide, and Draw reads "Draw one (equip). The stack keeps 2."; Divide 1
    from that seat gives rows of 1 and 2, and the GM seat reads the same two.
25. **Sell part of a stack** (walked last; it needs a priced market). Open the
    sale dialog on the spear stack of 3 at the place. *Observable:* Quantity is a
    number field from 1 to 3 and the label names 3 as carried. Type 2 and press
    Sell. *Observable:* one row remains and holds 1. Without the importer's price
    tables the walk stops blocked before its first step and none of this is reached.

## Teardown

Delete the disposable character, its items and the variation item. Confirm
no fixture items remain in `game.items`. The kept fixture
(`equipment/hands-probe`) stays, reset to its start shape. Steps 18 to 25 keep
their three fixtures: each shape deletes the tagged rows by id and writes the
baseline again, the coin and cards a sale makes are the run's own and are swept
by their tracked ids, and the walk quotes the sweep's result.


## The mounted overlay (added with its first release)

Fixtures: a disposable character "QA Rider" (no abilities) owned by the
Player seat, a second "QA Lancer" holding ability items named "Riding" and
"Mounted Combat", a disposable animal "QA Steed" (give it an Item named
"Military Saddle" for step 2's second half), and a disposable land vehicle
with carriage set to each value in turn for step 4. For step 2's unlinked
case, a scene created with `active: false`, a `monster` with
`prototypeToken.actorLink: false` placed on it as a token, and a second
character riding that token's actor. Enable the "Overlay: mounted saves"
setting.

Seats: the Gamemaster seat, which is `game.users.activeGM` and the client
that speaks the damage prompt; the Player seat; and the Assistant Gamemaster
seat. Join all three from one capture script, giving each `connect()` its own
`port`.

Drive notes:
- **A pre-update hook runs only on the client that makes the change.**
  Lower hit points with `api.eval` on the connection of the seat under test.
  An update made from the GM's connection says nothing about another seat's
  damage.
- **Place the unlinked token without a canvas.** Use
  `actor.getTokenDocument({x, y, actorLink: false})`, then
  `scene.createEmbeddedDocuments("Token", [td.toObject()])`. A monster token
  rolls its own hit points when placed, so write
  `token.actor.update({"system.hp.max": 9, "system.hp.value": 9})` before
  mounting anyone. `mountActor(rider, token.actor)` stores the token actor's
  own uuid.
- **An unlinked token's actor update runs `preUpdateActor`, not
  `preUpdateActorDelta`** (docs/lib/MODEL.md, "Lost before it ends"). Drive
  the delta's own pre-update with `token.delta.update(...)`, a write to the
  ActorDelta document. `tokenDoc.update({delta})` is another route
  (docs/lib/TESTING.md, "An unlinked token in the carry").
- **Count the prompts by id.** Give every fixture name one random token for
  the run. Before each fall, list the `game.messages` ids on the GM seat whose
  content holds the token. After the fall, read the new ids, `api.track` each
  one, and count them. Read `game.users.activeGM` in the same call as the fall:
  a peer's GM seat that joins mid-walk speaks in your place.

1. Mount QA Rider on QA Steed (`acksExtras.lib.mount.mountActor`) and make
   an attack roll with the rider (any target).
   *Observable:* a whispered "save to stay mounted" prompt reaches the GM
   and the rider's owner, naming the attack reason. An attack BY the steed
   prompts the same rider. Repeat with QA Lancer riding: no prompt — either
   proficiency waives it.
2. Damage either half of the pair, from each seat in turn. From the
   Gamemaster seat, lower the rider's and then the steed's hp. From the Player
   seat, lower QA Rider's hp, once by `actor.update` and once by changing the
   sheet's `system.hp.value` field. From the Assistant Gamemaster seat, lower
   the rider's hp and then the unlinked mount token's hp. Then heal the rider.
   Last, mount a second token of the monster on QA Steed, which unseats QA
   Rider, and lower the steed's hp from the Gamemaster and Assistant
   Gamemaster seats.
   *Observable:* every fall produces exactly one prompt naming the damage
   reason, authored by the Gamemaster seat, whoever lowered the hp; the steed's
   falls name the token's actor. A prompt
   about QA Rider is whispered to every GM and to the Player, and it is
   `visible` on the Player seat. Healing produces none. With the saddle item on
   the steed, or with the lancer's two proficiencies, a fall from any seat
   produces none.
3. Toggle the overlay setting off and repeat step 1.
   *Observable:* silence — every handler gates on the setting live, no
   reload.
4. Post the card (`api.equipment.mounted.mountedCombatCard(rider)`).
   *Observable:* the three mount-state rows, the war-trained line only for a
   war-trained steed — rename the steed "QA War Steed" at its default
   training and the line appears; set training explicitly to any non-war
   kind and it goes even with the name — the save obligations matching the
   fixtures, and the bonuses hint deferring the numbers to the imported
   proficiencies.

Teardown: dismount, delete every QA fixture, disable the overlay if the
world had it off.

## Weight in sixths, and bundled goods

Fixtures to create and destroy: one disposable `character`, one disposable
`item` named for the test.

1. **Entry is sixths.** Open a plain item's sheet. The band's weight field is
   labelled `1/6 st` and steps by 1. Type `1`.
   *Observable:* `item.system.weight6 === 1`, and the label beside the field
   reads `¹⁄₆`. Typing `6` reads `1`.
2. **No unrelated submit moves it.** Rename the item through the UI.
   *Observable:* `weight6` unchanged. There is no derived weight control left
   to write it, which is what makes this structural rather than guarded.
3. **A bundle counts once.** Set the item's quantity to 20 — the `Per` field
   appears on the Record panel — and set `Per` to 20, weight to 1.
   *Observable:* `weight6Of(item) === 1` — one full bundle. The band prints a
   single figure here, because at exactly one bundle the stated weight and the
   carried total ARE the same number; step 5 is where the two diverge and the
   paired display appears.
4. **The character sheet agrees.** Put it on the character.
   *Observable:* encumbrance rises by **1 sixth, not 20**. Read the encumbrance
   bar with your eyes, not only the API — core computes the sum and this module
   corrects it, so an API-only check can pass while the sheet disagrees.
5. **A part-used bundle is whole.** Set quantity to 21.
   *Observable:* 2 sixths, not 1.05. This is the `ceil` ruling; it is what
   distinguishes a bundle from a per-unit fraction. The band now shows the pair
   — `¹⁄₆ · ¹⁄₃`, one bundle's weight and the whole stack's. Open the item's
   sheet with the owning actor's sheet CLOSED; a known defect duplicates the
   title band otherwise and hides this readout.
6. **Annotate declares it.** Create an item named `Quiver, 9 Arrows` with no
   bundle, and press **Annotate**.
   *Observable:* `gear.per` becomes 9 and the weight does not multiply; the
   quantity stays what it was — Annotate never writes the count. Set the
   quantity to 4 and `per` by hand to something else, then re-annotate:
   *Observable:* both survive — a half-spent quiver does not refill, and the
   Judge's bundle size stands.
7. **Containers roll up bundled.** Stow the quiver in a container.
   *Observable:* the container's load counts one bundle, and its capacity rail
   is not over-full.
8. **Coin, from the sheet's control.** Give the character a `money` item whose
   description states a count of coins to a stone, and no rate of its own.
   Open the system's sheet on its inventory tab and press the wand in the
   stowed section's title.
   *Observable:* the coin's `gear.perStone` is the stated count, the notice
   counts the items annotated, and the character's `encumbrance.value6` moved
   by the difference between the two rates.
9. **Coin, from the macro.** Create a world `money` item with the same
   description and run the macro's source with no token selected (drive
   notes).
   *Observable:* the notice counts a coin stack in the world apart from the
   other kinds, and the world item's `gear.perStone` is the stated count.
10. **Weighed with roll automation off.** With a purse of several hundred
    coins on the character, read `system.encumbrance.value6`. Turn the
    roll-automation setting off, reload the page and read it again.
    *Observable:* the same figure, part-stone included, and
    `CONFIG.Actor.documentClass.prototype.computeEncumbrance` is still
    libWrapper's wrapper. Turn the setting back on and reload.

Teardown: `api.sweepTracked()` takes the item, the container, the character,
the world coin and the macro; confirm nothing named for the fixture remains
and that the roll-automation setting reads what it read before step 10.

## One clothing declaration

Fixtures to create and destroy: one disposable `character` owned by the Player
seat, and on it an `item` named for the test with `system.weight6: 6` (one
stone). `api.track` every item a step creates, including the embedded copy a
drag makes. Read encumbrance on the character sheet's bar as well as the API.

1. **The rail, from the Player seat.** Open the item's sheet, Construction
   panel, and set Base type to Clothing.
   *Observable:* `system.subtype === "clothing"` and the flag reads
   `clothing`, in one write; the encumbrance bar drops by one stone.
2. **Back off it.** Set Base type to Gear, then to Clothing again and then to
   Auto.
   *Observable:* Gear writes `system.subtype: "item"` and the stone returns;
   Auto unsets the flag and weighs it too, because the declaration left both
   halves.
3. **The subtype half** (core's sheet, a macro, the importer all write this):
   `item.update({"system.subtype": "clothing"})`.
   *Observable:* the flag becomes `clothing` in the same write, and the rail
   shows it.
4. **A create.** `Item.create` an `item` with `system.subtype: "clothing"` and
   no flag, as the importer writes one, and drag an item from core's clothing
   compendium onto the character.
   *Observable:* both carry the `clothing` flag as created, and weigh nothing.
5. **A disagreement already stored is left alone, then settled.** Build the
   disagreeing shape with the hook skipped:
   `Item.create({name, type: "item", system: {subtype: "item", weight6: 6},
   flags: {"acks-extras": {baseType: "clothing"}}}, {noHook: true})`. Rename it.
   *Observable:* the subtype stays `item`; an unrelated edit repairs nothing.
   Press Annotate on it.
   *Observable:* `system.subtype === "clothing"`, and Annotate's count
   includes it.
6. **One control.** Open a plain item's Record panel.
   *Observable:* no Kind select; Quantity and Max remain. On an `armor`
   document the rail's Base type list offers no Clothing.

Teardown: `api.sweepTracked()`; quote what it removed, what it could not find
and what refused.

## Weapon identity

What a weapon IS, and the three declarations that state it when nothing can
read it. Everything here is drivable from `api.eval` against the module API; the
last step is the one that has to be a real gesture.

### Fixtures

A disposable character `ZZ Weapon Identity Probe` with
`flags.acks-extras.weaponProficiency = "axe"` (the shape a class-training
effect leaves), carrying four weapons created on it:

| Name | Flags | Reproduces |
|---|---|---|
| `Francisca` | `skin: {base: "def.weapon.handAxe", baseName: "Hand Axe"}` | a template's printed descriptor over an imported base |
| `Francisca (bare)` | none | the same item with nothing to identify it |
| `Two-handed iron sword` | `skin: {base: "def.weapon.twoHandedSword", …}` | a name whose LOOSE match is a different, smaller row |
| `Hachereau` | `cookbook: {id: "def.weapon.battleAxe"}` | a row the importer minted from the reader's grid |
| `Sword, Two-Handed` | none | the catalogue's head-first name, with nothing else to read |

No base document has to exist: the resolver reads the recorded id and name, it
does not dereference them.

### Steps

1. **A skin keeps its base's identity.** `weaponIdentity(francisca)`.
   *Observable:* `{key: "handaxe", source: "skin"}`, `classifyWeapon().cat` is
   `axe`, and `isWeaponProficient(actor, profile)` is **true** — the reported
   bug, inverted.
2. **Nothing to read is still nothing.** The same on `Francisca (bare)`.
   *Observable:* `key: null`, `cat: "other"`, proficient **false**. This is the
   control: a weapon with no recorded base has no identity to read.
3. **The loose match does not beat a recorded base.**
   `weaponIdentity(sword)`. *Observable:* `twohandedsword`, and
   `classifyWeapon().damage2h` is `null` — the sword stops offering a
   two-handed figure at a smaller die than its own.
4. **A mint id identifies.** *Observable:* `Hachereau` → `battleaxe`, source
   `mint`.
5. **A declaration outranks all of it.** `setWeaponProfile(bare, "handaxe")`.
   *Observable:* source becomes `flag` and the item reads proficient.
6. **Grips answer ahead of size.** `setWeaponGrips(francisca, "2h")`.
   *Observable:* `handCost(profile, {twoHanded: false})` is 2 on a SMALL
   weapon. `setWeaponGrips(item, "auto")` → `profile.grips` is `null` again.
7. **Size declares and clears.** `setWeaponSize(item, "large")` then `"auto"`.
   *Observable:* `classifyWeapon().size` is `large`, then back to the table's
   own `small`.
8. **Stowing keeps the hands.** `setGearSlotList(item, [...hands, "belt"])`.
   *Observable:* `gear.slots` holds all four; the weapon is still wieldable.
9. **The controls are real.** Render the item sheet, press the pencil, then
   dispatch a genuine `click` on the Grips strip's *Two-handed* chip and a
   `change` on each of the Weapon type and Class selects.
   *Observable:* `getFlag("acks-extras", "grips")` is `"versatile"` (the
   inferred one-handed grip kept, the second added), `profileKey` is
   what was picked and `category` is the class chosen, which
   `classifyWeapon().cat` now reads ahead of the row's own — **re-read from
   `fromUuid` afterwards**, not from the
   open sheet's document. These controls live inside core's `<form>` and an
   un-stopped change re-renders the sheet from ITS form data; a check that
   reads the in-memory document cannot tell a persisted write from one that is
   about to be thrown away.
10. **A head-first name identifies by name.** `weaponIdentity` on
   `Sword, Two-Handed`. *Observable:* `{key: "twohandedsword", source: "name"}`
   and `damage2h` null. Draw it on a character and open the character sheet:
   its attack list shows **one** row for it, and a damage roll from that row
   rolls the item's own die — read the formula off the chat message, not the
   row's label, since the row and the roll are separate readings.

### Teardown

Sweep by the run's own uuids (`api.create` records them; `api.track` the four
items after they are made). Quote the sweep result.

## The Configure Proficiencies macro

What the macro stores for a weapon profile that is set, cleared or was never
stated, from a GM seat and from a player's. The prompt that answers a typed
name matching no weapon is not walked here.

### Fixtures

Two disposable scenes, each viewed on the driving client alone
(`scene.view()`; neither is activated), four `character` actors and a token
for each:

| Actor | `flags.acks-extras` as created | Token |
|---|---|---|
| stored | `weaponProficiency: "axe,sword"`, `styles: "single,missile,dual"`, `armorMax: "light"`, and one key the macro does not write | linked |
| blank | none | linked |
| base | `weaponProficiency: "bowcrossbow"` | **unlinked** |
| player-owned | `weaponProficiency: "axe,sword"`, `styles: "single,missile"`, `armorMax: "light"`, and one key the macro does not write; `ownership.default: 3` | linked, on a scene of its own with `ownership.default: 2` |

`api.create` records every one of them.

### Drive mechanics (learned live)

- **The macro's id** is `acksEqConfig0000`, and its dialog's title is
  `Proficiencies — <actor name>`. How a shipped macro is run, how an edit is
  walked before the pack is rebuilt, and how a compatibility warning is heard
  are docs/TESTING.md, "Walking a shipped macro".
- **The form** is checkboxes `input[name="style"]` and `input[name="grant"]`,
  a text field `input[name="named"]` and `select[name="armorMax"]`; Save is
  `button[data-action="ok"]`. The macro reads the form with `FormData` when
  Save is pressed, so what the controls hold at that moment is what is stored.
- **A profile with nothing stored opens with All weapons ticked**, and that
  box overrides every box under it. Untick it before ticking anything else.
- **Single-weapon and missile are stated, never offered.** Every save writes
  `styles` beginning `single,missile`.
- **Read what is stored from `_source`**
  (`(await fromUuid(uuid))._source.flags`, and a token's own from
  `tokenDoc.delta._source.flags`). An unlinked token's actor answers `flags`
  through its base actor, so the prepared read cannot tell an override from a
  value it inherits.
- **A player seat runs it only with `MACRO_SCRIPT` and sight of the
  compendium.** Read `macro.canExecute` on that seat before the step.

### Steps

Each step controls one token, runs the macro, brings the form to the state
named and presses Save.

1. **A stored profile is cleared.** On `stored`: untick every weapon box and
   empty the named field.
   *Observable:* `weaponProficiency` is absent from the stored flags; `styles`,
   `armorMax` and the key the macro does not write are unchanged; the notice
   reads `weapons unrestricted`; no `forced deletion` line.
2. **A profile is set.** On `stored` again: untick All weapons, tick Axes,
   Bows & crossbows and Two-handed, type `sword`, pick Medium.
   *Observable:* `weaponProficiency: "axe,bowCrossbow,sword"`,
   `styles: "single,missile,dual,twoHanded"`, `armorMax: "medium"`.
3. **Nothing stated, nothing stored.** On `blank`: untick All weapons.
   *Observable:* `styles: "single,missile"` and `armorMax: "heavy"` are
   written and no `weaponProficiency` key appears; no `forced deletion` line.
4. **An unlinked token keeps its own.** On `base`'s token: untick Bows & crossbows, tick
   Axes.
   *Observable:* the token's delta holds `weaponProficiency: "axe"`; the base
   actor still holds `"bowcrossbow"`.
5. **Clearing an unlinked token returns it to its base.** On the same token:
   untick Axes.
   *Observable:* the delta holds no `weaponProficiency` and the token's actor
   reads the base actor's `"bowcrossbow"` again. The notice still says `unrestricted`:
   it reports what was saved, which is no longer what the token reads.
6. **A player's own character.** From the Player seat in a browser of its own,
   with a GM client connected: step 1 on `player-owned`.
   *Observable:* the key is gone on the Player's client and on the GM client's
   copy of the actor; no `forced deletion` line on either console.
7. **A reload keeps it.** Reload the GM client.
   *Observable:* `stored`, `blank`, `base` and the token's delta read what
   steps 2, 3 and 5 left.

### Teardown

`api.sweepTracked()`; quote what it removed, what it could not find and what
refused.

## Two windows of one GM

Every window of the active GM user writes the loadout, so this walk needs two
of them. The effect must still be one document.

### Fixtures

- Two capture-driver seats as the SAME GM user, on two debug ports, both
  loaded after the change under test.
- A character the run creates, with chain armour, a shield and a sword
  equipped, made a Fighter through `acksExtras.classes.applyClass`.

### Drive mechanics (learned live)

- Read `/api/status` `users` with every seat of your own closed. Any other
  connection seated as that GM is a THIRD writer. If its page loaded before
  the change, it writes the old way and spoils the run; find its owner first.
  The census's active-user list cannot show this, because it lists users,
  not connections.
- In each page, arm a `preCreateActiveEffect` hook on loadout-flagged
  effects. It fires only in the window that sends the create, so it says
  which window wrote. A create with no local preCreate in either page came
  from a connection you do not hold.
- Core logs the losing window's refused create ("The _id [...] already
  exists within the parent collection"), and the delete or update another
  window overtook. Those lines are expected. A line prefixed
  `acks-extras | ... loadout sync failed` is not.

### Steps

1. From seat A, apply Thief to the Fighter, then wait 3 s.
   *Observable:* in both pages, exactly one loadout effect, `_id`
   `acksExtLoadout00`, `system.ac.mod -1`, AC 4. Each page shows at most one
   local preCreate.
2. From seat B, unequip the shield and equip it again, then wait 3 s.
   *Observable:* still one loadout effect under that id, AC 4.
3. From seat A, apply Fighter, then wait 3 s.
   *Observable:* no loadout effect in either page, AC 5.

### Teardown

`api.sweepTracked()` on the seat that created the fixture; quote what it
removed, what it could not find and what refused.

## Armour Training's step

The step an Armour Training ability raises the armour rungs by is its
imported `modifies`/`armor` row's value times its rank; with no row the
Stats tab's line is blank, and its label's tooltip is the page reference
alone (MODEL, "Armour Training's step").
Walked by `tools/live/typed-modifiers.mjs` (`STAGE=3`), which marks the two
items `equipment/armour-step-hand` and `equipment/armour-step-row`.

### Fixtures

- **Kept, `equipment/armour-step`**: a `character` with
  `flags.acks-extras.armorMax` `"veryLight"` and no class training effect,
  carrying two `ability` items:
  - "Armour Training" made by hand (no `cookbook` flag, no
    `extras.effects`), `extras.qty` 1;
  - a copy of the imported Armor Training proficiency (from the world
    library after a Proficiencies import with the RR mapped, or
    `api.fixture` with `flags.acks-extras.cookbook.id`
    `def.prof.armorTraining` and one `extras.effects` row
    `{type: "modifies", refs: ["kw:armorproficiency"], domain: "armor",
    value: {kind: "flat", flat: 2}, mode: "add"}`, an invented step),
    `extras.qty` 1.
  Each step below brings it to this shape first: both items present, the
  quantities and the row's value as listed.
- The imported library item `def.prof.armorTraining`, for step 1. Build it
  by importing Proficiencies with the RR mapped; it is the import's, so it is
  not tracked or swept.

### Steps

1. GM seat. Open the library Armor Training item's sheet, Mechanics tab.
   *Observable:* the Imported mechanics list holds a Modifies row whose face
   ends in a signed step; the row has Edit and Delete buttons. Open Edit.
   *Observable:* an editor window titled with the item's name, Domain
   "Armor", Value kind Flat and the flat box holding the step the page
   prints (hover nothing; read it against RR ch. 3, Armor Training).
   Close without changing it.
2. GM seat, the fixture's Stats tab. *Observable:* under the armour rungs, a
   line for the hand-made "Armour Training" with no figure and "· step not
   imported", whose tooltip says the step is read on import or set on the
   row; a line for the imported copy reading `+2`, whose tooltip names a
   step of 2 times rank 1 and the cite. The lit rungs end at Medium
   (very light plus 2).
3. Set the hand-made item's `extras.qty` to 3. *Observable:* its line still
   shows no figure; the lit rungs do not move. (`qty` is a count the item
   records, not a rank; rank is the number of same-named copies.)
4. On the imported copy's sheet, Edit the row and type 3 into Flat (an
   invented figure, the Judge's). *Observable:* the Stats line reads `+3`,
   the rungs end at Heavy; `item.flags["acks-extras"].extras.effects[0].value`
   is `{kind: "flat", flat: 3}` and the row's `refs` and `domain` are as they
   were. Restore the flat box to 2.
5. Give the character two more hand-made "Armour Training" copies (rank 3,
   built and swept by the run). On the first one's sheet, Add a row: kind
   Modifies, Domain Armor, Value Flat 2. *Observable:* its Stats line now
   reads the rungs it adds (step 2 × rank 3), the other two copies' lines are
   still blank, and the rungs end at Heavy. Delete the row again.
   *Observable:* the line is blank again. Delete the two extra copies.
6. **Player seat** owning the fixture: open both item sheets. *Observable:*
   the Imported mechanics rows show no Edit, Delete or Add controls; the
   Stats tab lines and their tooltips read as on the GM seat.

### Teardown

The fixture stays. Nothing else is built.

## What every class throws

A flask, a bottle, a rock or a torch is proficient for a character who holds no
grant for it (MODEL, "What every class throws is not a grant").

### Fixtures

- **Kept, `equipment/anyone-throws`**: a `character` with
  `flags.acks-extras.weaponProficiency` `"swordDagger"`, carrying copies of
  the world's imported "Flask of military oil", "Flask of unholy water",
  "Dart" and "Sword" (from the cookbook item compendium), and a hand-made
  `weapon` "Torch" with `system.melee` and `system.missile` true. Each step
  sets `system.equipped` on what it names and off on the rest first.
- Needs `proficiencyEnforcement` on and the non-proficient table imported;
  with no table the penalty rows are empty and steps 3–4 prove nothing.

### Steps

1. Draw each weapon in turn. *Observable:* `api.getLoadout(actor)` reports
   `nonProficientUse: false` for the oil, the unholy water (a name the table
   does not print, identified as holy water), the torch and the sword, and
   `true` with a `weaponNotProficient` violation for the dart, which is granted
   by name, not by the rule; `classifyWeapon(item).anyoneThrows` is true for
   the first three only.
2. Character sheet, Rolls tab. *Observable:* the dart's row carries a
   Non-proficient tag; the oil's and the unholy water's do not; the torch's
   melee row carries it and its thrown row does not.
3. Draw the oil and press its row. *Observable:* the attack-throw dialog
   reads `1d20`, "Hits on 10+", with no Non-proficient line. Roll it; the
   chat card's formula is `1d20`. The card is the run's: delete it by its id.
4. The same with the dart, then Cancel. *Observable:* the dialog reads
   `1d20 - 1` with a Non-proficient line carrying the imported figure.
5. Draw the torch and press its melee row. *Observable:* `1d20 - 1` with the
   Non-proficient line. Pick Thrown under Attack type in the same dialog.
   *Observable:* `1d20`, no line. Cancel.
6. The Stats tab's Training pills. *Observable:* no pill lit that the
   `swordDagger` grant does not light.
7. A Judge's own grenade needs no tag. Add to the fixture a hand-made missile
   `weapon` "Smoke charge" (no row, no tags) and set `system.equipped` on it.
   *Observable:* `classifyWeapon(item).anyoneThrows` is false. Then, one at a
   time: set its Weapon type (Construction tab) to the imported Military Oil
   row; rename it "Smoke flask"; add the custom tag `splash` (rename it back
   first). *Observable:* `anyoneThrows` is true after each, and false again once
   each is undone. A custom tag `grenade` alone leaves it false, and the
   item sheet's tag editor offers no Grenade suggestion. Undo the last edit; the
   item is the run's, tracked and swept by its id.

### Teardown

The fixture stays; the step 3 card and the step 7 item are swept by id.

## Gear nobody annotated

A garment that declares no place is worn where its name puts it (MODEL, the
gear flag's storage row).

### Fixtures

- **Kept, `equipment/unannotated-belt`**: a `character` carrying an `item`
  "Leather belt" with no `flags.acks-extras.gear`, as a price-list row from
  before this change carries it (a copy of the cookbook item compendium's
  "Leather belt", or an `item` built with the bare name), owned (level 3) by
  the Player seat. Each step starts it unworn with no gear flag:
  `item.unsetFlag("acks-extras", "gear")`.

### Steps

1. Character sheet, Equipment tab, the belt's row. *Observable:* a Wear control
   whose tooltip reads "Wear it — Belt".
2. Press it. *Observable:* one write sets
   `flags.acks-extras.gear` to `{slots: ["belt"], wornAt: "belt", …}`, and the
   belt moves to the Belt bucket on the left.
3. Press the control again (now "Take it off (Belt)"). *Observable:* `wornAt`
   clears and `slots` stays `["belt"]`.
4. **The item sheet's EQP cell.** Open the plain belt's item sheet with its
   `gear` flag deleted. *Observable:* not simple mode — the tab strip and the
   right rail show, and the rail's first cell is EQP. Press EQP.
   *Observable:* the flag becomes `{slots: ["belt"], wornAt: "belt", …}` and
   the cell reads "EQP Belt". Press it again to take it off.
4b. **The Follower Card's toggle.** Give a hireling `character` actor (marker
   `equipment/follower-belt`) a plain belt with no `gear` flag, open it on the
   Follower Card sheet, and find the belt in the Equipment list.
   *Observable:* a shield toggle (`data-action="fcToggleEquip"`), not the
   faint circle. Press it. *Observable:* the flag becomes
   `{slots: ["belt"], wornAt: "belt", …}` and the shield turns solid. Press it
   again: `wornAt` clears.
5. Set the flag to `{slots: []}` (a declaration of nowhere). *Observable:* no
   Wear control on the row, `wearableSlots` is `[]`. Unset it again.
6. **Player seat** (the capture driver's `connect({user: "Player"})`): steps
   1–3 on the owned fixture. *Observable:* the same control and the same two
   writes. The driver has no pointer input; a page-context `click()` on the
   control runs the sheet's action as that seat.
7. **The system's own sheet.** Render the actor with core's `Ct` sheet class
   (not its default), Inventory tab. *Observable:* the injected control on the
   belt's row reads "Wear it — Belt" and makes step 2's write.
8. **A stack.** A copy of the belt with `system.quantity` 2, tracked.
   Press "Split one off the stack". *Observable:* a new one-belt item with
   `{slots: ["belt"], wornAt: "belt"}`, the stack at 1. Track the new item.
9. **Annotate.** On core's sheet, the annotate control in the inventory's
   wear section. *Observable:* "Annotated N item(s)"; each belt gains
   `slots: ["belt"]`, and a worn one keeps its `wornAt`. Sweep the step 8
   items and unset the fixture's flag.
9b. **Annotate keeps what is set.** On the fixture, a tracked "Backpack" with
   `gear: {slots: ["back"], capacity: 3}`, a tracked "Cloak" (subtype
   clothing) with `gear: {slots: ["back"], capacity: 0.5, wornAt: "back"}`,
   and a tracked "Battle Axe" weapon with `system.size` "large". Press
   Annotate gear on the character sheet's Equipment tab. *Observable:*
   "Annotated N item(s)." (wait for it: the pass writes one item at a time);
   the backpack's and the cloak's `slots` and `capacity` are as set, the cloak
   still worn at the back, the axe has its `profileKey` and no
   `flags.acks-extras.size`, and an unannotated belt beside them still gains
   `slots: ["belt"]`. A second pass through the macro's own step,
   `acksExtras.equipment.annotateItem(axe)`, leaves the size unset too (the
   macro itself, with no token selected and no assigned character, sweeps
   every item in the world). Sweep the three.
10. **The importer.** With the rules book open on the seat, snapshot every
   world item whose `flags.acks-extras.cookbook.id` starts `def.priced.`, then
   run the price rows alone in Repair in place: the importer module's
   `importPricedGear(undefined, {repair})` with `repair` a `repairTally()`
   whose `tables` is `{"priced"}`. The Manage imports Equipment step in that
   mode also rewrites every equipment entry. *Observable:* every held row
   that declared no place and has an inferred one gains a `gear` flag, and
   no other field of any row changes; a second run changes nothing. The
   create path (a row this world does not hold yet) is not walked here: it
   needs a world without the price rows.

### Teardown

The fixture stays, with its Player ownership. The importer step's writes are
the import's, not the run's: they are neither tracked nor swept.

## Grants written as overrides

Every CSV grant an item's effect states counts, whatever its change type,
beside the class training's own (MODEL §3). The shape under test is a world
that holds items whose effects are all `override` at priority 50.

### Fixtures

- **Kept, `equipment/override-grants`**: a `character` with no
  `weaponProficiency`, `styles` or `armorMax` flag, carrying, each found by
  `flags.world.fixturePart`:
  - six `ability` items, each with one transfer effect whose one change is
    `type: "override"`, `priority: 50`: `weaponProf` `axe` (`grant-a`) and
    `bowcrossbow` (`grant-b`), `styleProficient` `weaponShield` (`style-a`) and
    `twoHanded` (`style-b`), `armourProficiency` `light` (`armour-a`) and
    `medium` (`armour-b`). Names are neutral (`QA override grant <part>`);
  - four bare `weapon` items: Sword, Hand Axe, Short Bow, Spear (`w-sword`,
    `w-axe`, `w-bow`, `w-spear`);
  - an actor effect (`hand-override`) overriding `weaponProf` with `crossbow`;
  - a class training effect granting `sworddagger`, written the way the Stats
    tab's Training pills write it:
    `toggleTraining(actor, "weapons", "sworddagger", {create: true, on: true})`
    (`scripts/classes/training.mjs`), an `add` at priority 20.
- Needs `proficiencyEnforcement` on and the non-proficient table imported
  (`nonProficientFigures().attackThrow` not null); without it the Spear's
  control proves nothing.
- Each step starts with nothing equipped and the three profile flags unset.

### Steps

1. Read the sets. *Observable:* `collectStringFlags(actor, "weaponProf")`
   holds `axe`, `bowcrossbow` and `sworddagger`; `trainedStyles(actor)`
   holds `weaponshield` and `twohanded`; `armorMax(actor)` is `medium`.
   *Control:* the replaced reading (an override resets the set), replayed over
   `orderedChanges(actor, "flags.acks-extras.weaponProf")`, keeps one token.
2. Equip each weapon alone; equipping round-trips through the server, so wait
   for its `updateItem` hook before reading. *Observable:* `getLoadout(actor)`
   reports `nonProficientUse: false`, and `attackThrowRows` carries no
   Non-proficient row, for the Sword, the Hand Axe and the Short Bow; the
   Spear, granted by nothing, reports `true` and carries the row.
3. Equip the Hand Axe and open its attack throw
   (`actor.makeAttackThrow({item, attackType: "melee"})`). *Observable:* the
   dialog has no Non-proficient line. Cancel; no chat card is posted.
4. Character sheet, Effects tab. *Observable:* the hand-made override's row
   reads `weaponProf crossbow`, with no `=` before the value.

### Teardown

The fixture stays, with nothing equipped. A card step 3 posted despite the
Cancel is the run's: delete it by its id.

## Armour class is the system's sum

Core's AC adds every equipped armour not typed "shield" to its base and every
equipped shield to its shield figure; the loadout effect writes no armour-base
change (MODEL, "Armour class is the system's sum"). Walked by
`tools/live/equipment.mjs`, section `== armour class is the system's sum ==`.

### Fixtures

- **Kept, `equipment/ac-sum`**: a `character` carrying three invented armour
  items with plain-number quantities: a `medium` suit stating AC 4, a `light`
  helmet whose name reads helm stating AC 1, and a `shield` stating AC 1. A
  run first takes everything off and sets the stored `system.ac.mod` to 1.

### Steps

1. Equip the suit, then the helmet, then the shield, waiting for the loadout
   effect to settle after each. *Observable:* after the helmet,
   `system.ac.value` equals the worn pieces' figures, once each, plus the
   Dexterity modifier and the stored `system.ac.mod`. After the shield, it
   equals the same plus the loadout effect's share of `system.ac.mod`, which is
   0 or the shield's own AC taken off (the style rule, where the fixture has
   no Weapon & Shield style under enforcement; the section prints it as
   `other`).
2. Read the loadout effect's changes on `system.ac.mod` after each piece.
   *Observable:* after the suit and after the helmet there are none, and after
   the shield the only one is the shield's own cut, if any.
3. Open the character sheet on its Stats tab. *Observable:* an Armor Class row
   tooltip names the suit with its figure and the helmet with its figure, in
   the armour part.
4. By hand, on `equipment/override-grants` (above), which is trained in
   medium armour and in the Weapon & Shield style: give it copies of the three
   pieces and equip the suit, the shield, then the helmet. *Observable:* AC
   holds every piece once after the shield and after the helmet, the loadout
   effect writes nothing to `system.ac.mod`, and
   `getLoadout(actor).nonProficientUse` is false. Take the copies off and
   delete them by id.
5. By hand, the load-time rebuild: with the suit and the helmet on, delete the
   loadout effect, close the window and connect a fresh one, toggling nothing.
   *Observable:* within the ready pass the elected window writes the effect
   again, and AC is the same before the delete and after the reload.

### Teardown

The fixture stays with its armour unequipped and its stored bonus at 1.

## Weapon rows, and the silver and masterwork figures

The `weapons` ruledata document is built from the minted library weapons;
the silver plating and the masterwork tiers read the library's variation
documents (MODEL, "Weapon rows" and "The silver and masterwork flags read
the imported documents").

### Fixtures

- **Kept, `equipment/layer-sword`**: a world weapon with no layers. Found by
  its marker; built from any imported sword row when nothing carries it.
- **Setup is the subject for the figures.** The library variations
  `material.silver` and `masterwork.*` are the import's own. A world that
  imported the rules book has them; for the absent case, remove the import
  with the driver's `api.retire` and reimport, tracking what the import made.

### Steps

1. After `ready`, read `acksExtras.lib.tables.getTable("weapons", "grid")`.
   *Observable:* one row per imported weapon, keyed by the tail of its mint id
   (`def.weapon.<tail>`, folded), each with a `name`, a `block` (the grid
   sub-header, null on an item minted before it was recorded until a repair),
   its damage `types` and a `cite`; `citeOf("weapons", "grid")` names a page.
   `rowsReady()` (module-internal: import `weapon-rows.mjs`) resolves once
   these are in the registry, and
   `acksExtras.weaponRowsChanged` fires once after an edit's republication
   (listen with `Hooks.on`). Edit one library
   weapon's damage and read again: the row follows. Delete that weapon: its
   row is gone. A weapon on an actor moves nothing. A weapon imported before
   the system's own weapon fields were written gives no row.
2. Set `layer-sword` to the damage tier and to Silvered (Details). With the
   variations imported, *Observable:* the stamped fields equal the
   documents' figures; the ledger lines' tooltips name the document and its
   page. A hand-made `masterwork.weaponDamage` variation reads *Set by hand*.
3. Remove the variations from the library. *Observable:* the next recompute
   stamps nothing, the ledger lists each layer with a blank figure and no
   tooltip, and the Net row leaves the layers out.
4. **Player seat** (`connect({user: "Player"})`): repeat step 2's recompute
   on an owned item. *Observable:* the figures read as the GM seat read them;
   a seat that cannot open the shelf reads them blank, which is the case
   this step is looking for.
5. Where a minted variation's figure came from (`printed-layers.mjs`
   `sourceOf`, `provenanceTip`) is checked offline: the import stamp's
   `cookbook.read`, a Judge's edit reading *edited by hand* and naming the
   page, and a repair putting the page's figures and the stamp back are in
   `tools/importer/test-refresh.mjs` (the variation case); the three tooltips
   are in `tools/test-equipment.mjs`. No live step walks it.
6. **A library weapon edited after the shelf's cache lifetime keeps its row
   count.** Reload the seat, wait for `weaponRowsChanged`, and read the count:
   `Object.keys(acksExtras.lib.tables.getTable("weapons","grid")).length` (N).
   Open no library document and wait 300 s or more in the foreground, logging
   the elapsed seconds. *Observable:* the weapons shelf (`ACKS Cookbook — Item`,
   via `acksExtras.lib.library.libraryPacks("Item")`) holds fewer documents
   than its `index.size` (Foundry has evicted them). Edit one minted weapon's
   damage from the shelf (Compendium Packs → ACKS Cookbook — Item → the weapon
   → its sheet). *Observable:* after `weaponRowsChanged`, the count is still N,
   the edited row carries the new damage, and a Draw on that weapon's row from a
   character sheet answers without the wait of the first Draw after a load.
   Restore the damage afterwards. The first Draw after a reload and a Deal of a
   hoard with no magic are timed by `tools/live/perf-leads.mjs`
   (`firstUnequip.rowsPublication`, `firstDeal`).

### Teardown

The kept sword stays; re-import the variations if step 3 removed them.

## Weapon rows not imported

Every weapon reader answers when the weapon table holds no rows (MODEL,
"Weapon rows not imported — what every reader does"). The world's rows are the
imported ones, so the empty case is reached by registering an empty
source through the seam for the length of the check. (Nothing ships a weapon
any more: the rows are the world's imported ones. "Weapon rows read from the
book", below, walks the rows themselves and the layers of the registry.)

### Fixtures

- **Kept, `equipment/weapon-nulls-actor`**: a character the Player seat owns,
  with an invented melee weapon, a container that states a capacity
  (`flags["acks-extras"].gear.capacity`), a container that only declares it
  holds gear (`gear.holds`, no capacity) and a one-token weapon-proficiency
  list (`small`). Found by its marker; built from those items when nothing
  carries it. Each run's shape step declares the weapon's type
  (`setWeaponProfile`) to a row that states a class and a size, clears any
  declared class, size or grips, and puts the gear records back.
- **The source is the subject of step 3.** `registerWeaponSource` returns the
  source it replaced; keep it and put it back in a `finally`, then assert the
  restore by the same first row object and the same key count, not by a flag.

### Steps

1. Reload each seat under the boot recorder
   (`Page.addScriptToEvaluateOnNewDocument`; `connect()` itself hooks after
   `ready`). *Observable:* `init`, `setup` and `ready` all ran, and no error
   recorded names equipment, the weapon seam or `rowsReady`.
2. With the world's own source registered, open the weapon's item sheet fresh (close
   it, render it again) and the character's sheet on its Equipment tab, on
   both seats. *Observable:* the construction panel is in the Details part,
   and the Rolls rows render. The class, size and grips rows each carry the
   *read from the weapon table's row* tooltip as `data-tooltip-text` on the
   row, never on the select (a select disabled until the sheet is armed raises
   no pointer events); the type row carries the *set on this item* one. No
   text of any kind where a figure is missing: the notes, the class and size
   rows, the Rolls lines and the Rolls tags are blank. The container that
   states a capacity shows it; the one that only holds gear shows its load with
   no capacity, and its load line hovers the shipped page alone ("Blank figures
   and their page", step 3).
3. Register an empty source, and render a fresh item sheet and a fresh
   character sheet inside the one `try`. *Observable:* there is no type note,
   the grips note names the grips alone, the class and size rows show an Auto
   option with no guess, all four figures hover the weapon grid's page alone
   ("Blank figures and their page", step 4), and a Rolls row carries no
   proficiency tag and no refusal. The character sheet still renders
   the weapon and both containers.
4. After the `finally`. *Observable:* the first row is the same object, the key
   count is the one found, and a fresh item sheet reads from the row again.
5. *Observable:* no console error on either seat over the whole walk.
   `tools/live/equipment-weapon-nulls.mjs` walks steps 1 to 5. What it
   cannot reach: a Judge-edited row that omits one field (the unit
   suites cover it), a table that finishes loading after `ready`, and the
   Training pills, which are the character sheet's `stats` tab.

### Teardown

The kept actor stays. The walk writes nothing else; its sweep is empty and is
printed.

## Weapon rows read from the book

Nothing in the module ships a weapon: the rows are the `weapons` document the
importer published from the Judge's own copy, placed on classes and Weapon
Focus groups by the `weaponLists` document (MODEL, "Weapon rows read from the
book"). No walk drives the rows alone: the checks are offline suites, and the
item sheet's class row, with rows and without, is walked by
`tools/live/equipment-weapon-nulls.mjs` ("Weapon rows not imported", above).

A world with the grid but no `weaponLists` document (the registry shows the
`weapons` doc and no `weaponLists`) has every class, focus and kind row
unplaced. The lists are imported with the
two books open for the session only (`connectBookUrl(id, path, { remember:
false, bridge: false })` for the Revised Rulebook and the Judges Journal), then
`acksExtras.importer.cookbookImportTables(["weaponProse"])`: seconds, not the
full table run, and the binding assembles `weaponLists` at world priority.
The import is a kept fixture; read the registry on the page a few seconds
after `ready`, since the grid publishes only once the library has loaded
(`rowsReady()`), and a snapshot taken at `ready` sees no rows.

### Where the checks live

- A weapon named for a placed row reads that row's key, class and size; a size,
  damage type, profile key or class declared on the item outranks the row, and
  taking it off returns the row; with the lists out of the registry no class is
  placed and no pick resolves, with the grid out there is no row, key, class or
  size: `tools/test-weapon-source.mjs`.
- Placement of rows on classes, Weapon Focus groups and options, and the
  registry's override and withdrawal layers: `tools/test-weapon-lists.mjs`.
- Grants against a listed class, a weapon no row names proficient and
  undecided, Annotate writing the identity alone, the training units following
  the rows: `tools/test-weapon-nulls.mjs`. A Martial Training or Weapon Focus
  pick worded as an imported noun, and the throwables kinds' readied figures
  (`equipmentClass`): `tools/test-equipment.mjs`.
- The census over the weapon rows the books themselves yield (every grid row
  named, rows placed on a class and a Weapon Focus, the same placements read
  through the seam): the local-only `tools/rules-tests/test-weapon-rows-book.mjs`,
  run by `npm run test:tree` on a machine that holds the books.

## Figures the book prints

A container's capacity, the sizes Weapon Finesse takes and the unarmed
strike's die arrive from the rules book and reach a consumer only as read
(docs/equipment/MODEL.md, "Figures the book prints, and what is read without
them"). Walked by `tools/live/equipment-printed-figures.mjs` on the GM seat with
the rules book connected, and on the Player seat for the registry. The walk
prints booleans and counts, never a page figure or a row's name.

### Fixtures

- **Kept, `equipment/printed-figures-actor`**: a character the Player seat
  owns with three items found by name: a container whose gear flag the walk
  brings to what the importer writes for a price row that states a capacity
  (the row is one of the real grid's, bound by the importer's own `pricedDoc`
  and given `holds`, the declaration Annotate adds by name), a container that
  only declares it holds gear, and a plain sack. Each run clears the gear and
  import-stamp flags of all three and rewrites those shapes before its first
  check.
- **The tables are the world's**: the equipment document's `weaponFinesse` and
  `unarmedStrike` tables. When either is absent the walk runs the Rules tables
  import for the `equipment` document from the staged rules book. "Absent" is a
  Judge's override of the table written through the Ruledata Browser's own
  `setOverride`, never an edit of the world's imported layer, and a table
  that already carries an override the run did not write is left alone and the
  step fails by name.

### Steps

1. The price grid is read from the open book. *Observable:* seven rows state a
   capacity in their own label, all on one page; the equipment tables hold a
   finesse list of sizes with at least one taken and one refused, and a die
   the module's strike carries.
2. The container bound from a price row. *Observable:* the Details tab shows
   Holds other items ticked and a filled capacity field, whose label tooltip
   is `printed.fromPage` with the stamp's citation; the Contents tab shows the
   figure with the same tooltip. Press the pencil, type a
   capacity over it: the tooltip becomes `editedByHand`. Clear the field:
   `holds` stays, the capacity is gone and the tooltip is empty. The Player
   seat's model reads the same.
3. The container with no stated capacity. *Observable:* a container with no
   limit; the capacity field is empty and its label hovers a page alone: the
   shipped page on a hand-made container, the container's own `cookbook.cite`
   on an imported one ("Blank figures and their page", steps 1 and 2). The
   Contents tab shows the load with no capacity figure.
4. Holds other items. Press the pencil on the plain sack, then the checkbox.
   *Observable:* `gear.holds` is true and no capacity is stated; the capacity
   field appears empty; a figure typed there reads `byHand`; unticking the box
   writes `holds` false and clears the capacity.
   Then wipe the sack's gear flag and give it a lock record (`locked`, a
   `lockMod`, a `quality`, one `keys` entry naming another of the actor's
   items). *Observable:* the sack is a container (`isContainer`) with its
   capacity field, and the box reads unticked; ticking reads ticked; unticking
   reads unticked again and the record, read key-sorted, is what it was (no
   `fragile: false` added by the change event's submit). Type into the lock's
   quality field and fire its change. *Observable:* the record's `quality` is
   the typed text: a record field that fires still writes.
   Then wipe the sack again, tick the box, press one accept chip (the record
   gains `accepts`) and untick. *Observable:* the record is gone, the sack is
   no container, the box reads unticked and the capacity field is gone.
5. Weapon Finesse. Override the table to hold no sizes, then one size, then a
   value that is not a list. *Observable:* with none the gate refuses nothing
   and `finesseSizesImported` is false; with one size exactly that size is
   taken and the other three refused; a value that is not a list counts as
   none.
6. The unarmed strike. *Observable:* imported, the strike's formula is the
   table's die and no window opens. With an override holding none, `rollUnarmed`
   opens the strike's prompt (field, keep box and hint on the Judge's seat):
   an answer that is not one `NdM` die is refused on the window, which stays
   open; Attack with the box unticked posts the attack card and keeps nothing
   (tracked, swept by id); ticked, the die is the world's override and the next
   press opens no window. On the Player's seat, which owns the fixture, the box
   names the character: ticked, the die is the character's flag, the Judge's seat
   holds a whispered offer card drawn with its press, the Rolls tab's row shows
   the die with its mark and a clear control, and pressing the card writes the
   world's die; clearing the character's die removes the flag and the mark. A
   seat that owns nothing and has no permission (the field and Attack alone) is
   not on this fixture and is the unit suite's. An invented die in the override wins; text that is not `NdM` counts
   as none.
7. Clear the run's two overrides. *Observable:* none left, and the registry
   serves the imported counts again on both seats.

What it cannot reach: the equipment tab's container header (the actor sheet's
bucket note), the Effects tab's Granted While Equipped row for a finesse effect
(needs an equipped weapon and roll automation on), and a
rebuild that rewrites a stamped capacity (`REPAIR` is covered by the unit
suites only).

### Teardown

The kept actor stays. The run's own cards are tracked by id and swept by that
list, and the sweep object is printed; the overrides are cleared in a
`finally`.

## Special maneuver figures

Every maneuver penalty, Combat Trickery's reduction and save modifier, the
weapon qualities' bonus and the hooked weapon's arrive from the rules books
and reach a consumer only as read (docs/equipment/MODEL.md, "Figures the book
prints, and what is read without them"). GM seat with the Revised Rulebook and
the Monstrous Manual connected, and the Player seat for the registry. The walk
prints booleans and counts, never a page figure.

### Fixtures

- **Kept, `equipment/maneuvers-actor`**: a character with the manoeuvre
  overlay's setting on, the sword and a whip (the weapon row that carries the
  Flexible quality) in its items, and a `maneuverTrickery` effect naming
  `knockDown` and `incapacitate` (a manoeuvre with a save and one without).
  Found by the marker, else built.
- **The tables are the world's**: the `equipment` document's five maneuver
  tables. When one is absent the walk runs the Rules tables import for the
  `equipment` document from the staged books. "Absent" is a Judge's override
  written through the Ruledata Browser's own `setOverride` with the field
  blank, never an edit of the imported layer; an override the run did not write
  fails the step by name.

### Steps

1. The import. *Observable:* `maneuverDisarm` holds two numbers,
   `maneuverPenalties` seven, `combatTrickery` three, `maneuverQualities`
   three and `hookedWeapon` two; every one is a finite number and `citeOf`
   answers a page for each table.
2. Open the sword's sheet on the Rolls tab. *Observable:* a Special
   Manoeuvres group of seven rows, each showing a signed figure on its line
   and in the pinned-roll cell; the Knock Down and Incapacitate rows carry the
   Trickery tag and a figure above the others'; hovering the line names the
   parts (Base, Combat Trickery) and the pages read from. The whip's Disarm
   row names a Flexible part.
3. Press Roll on Knock Down. *Observable:* the attack dialog lists a row
   labelled as the manoeuvre whose value is the row's figure, and the card
   posts (track its id, sweep by it).
4. Override one `maneuverPenalties` field with an invented number. *Observable:*
   that row's figure changes, its tooltip names the Ruledata Browser instead of
   a page, and the other rows do not move. Clear it; the imported figure
   returns.
5. The absent case. Blank `maneuverPenalties.knockDown` in an override.
   *Observable:* the Knock Down row shows no digit on its line, its pinned
   cell and its tooltip, and is still rollable; Roll posts no notice; the attack
   dialog carries no manoeuvre row; the other rows are unchanged. Blank
   `combatTrickery.reduction` instead: the Trickery rows go blank and a plain
   row does not.
6. Read the five tables on the Player seat. *Observable:* the same key counts.
7. Clear the run's overrides. *Observable:* none left, and the registry serves
   the imported counts again on both seats.

What it cannot reach: a manoeuvre declared through a macro's `acksLib.maneuver`
with a part unread (the throw goes out without the row and no warning is
shown; the unit suite covers the null), and the `targetShaft` option, which
nothing in the module passes. The maneuver's save card has its own recipe
below.

### Teardown

The kept actor stays. The run's own cards are tracked by id and swept by that
list, and the sweep object is printed; the overrides are cleared in a
`finally`.

## The maneuver's save card

A maneuver that calls a save posts a card for its target after a hit
(docs/equipment/MODEL.md, "The maneuver's save"). GM seat plus a Player seat
that owns the target token; the roll-automation and maneuver-overlay settings
on, the equipment tables for the maneuvers imported (the card's figure is the
imported Combat Trickery save modifier and disarm's two-handed bonus).

### Fixtures

- **Kept, `equipment/maneuvers-actor`** (the fixture above): the attacker,
  with the sword in hand and Combat Trickery naming `knockDown`.
- **Kept, `equipment/maneuver-target`**: a `character` actor with one weapon
  equipped (a one-handed one) and a linked token on the scene, owned by the
  Player seat; **`equipment/maneuver-target-monster`**: a `monster` actor with
  a token, no weapon and no stated size.
- Both targets' tokens are targeted before each roll (`game.user.targets`),
  and the sheet's attack throw is forced to hit and to miss by rigging the die
  (`CONFIG.Dice.randomUniform`: on core 14, 0.025 throws a 20 and 0.975 a 1).

### Steps

1. Weapon sheet → Rolls tab → Knock Down against `maneuver-target`, die rigged
   to a 20 (the attack hits). *Observable:* the chat log gets, after the attack
   card, a card titled "Knock Down: <attacker> against <target>" with the page in
   its subtitle; one row for the target carrying the Paralysis save, the figure
   after it is the Trickery save modifier, its tooltip naming Combat Trickery,
   the figure and the page. (Size-adjusted: the target is man-sized and so is the
   character.) Track the card's message id.
2. Press Save on the Player seat that owns the token. *Observable:* the row
   reads Saved or Failed with the throw's total and target; the GM seat's row
   shows the same; **neither actor changes** (no condition, no HP, no item).
   The attacker's owner who does not own the target sees no row.
3. Die rigged to a 1 (a miss). *Observable:* no second card.
4. The same Knock Down against `maneuver-target-monster`. *Observable:* a card
   posts with no save named and the Judge's line; on the GM seat the row offers
   Passed and Failed; pressing one writes the verdict marked as the Judge's
   call, and the Player seat has no press.
5. Disarm against `maneuver-target` (one weapon, one-handed). *Observable:* the
   save is named with no figure (a zero is left off). Equip a two-handed weapon
   on the target instead: the figure is disarm's two-handed bonus, with a "Two-
   handed grip" part in the tooltip.
6. Incapacitate, and Sunder. *Observable:* Incapacitate posts no card (it calls
   no save); Sunder posts the Judge's card with no save named.
7. Turn the maneuver overlay off and roll Knock Down on a hit. *Observable:* no
   card. Turn it on again.

What it cannot reach: a maneuver rolled with roll automation off posts nothing
(the seam is not installed; checked offline only), and a target with no token
on the scene (nothing to target).

### Teardown

The kept actors and tokens stay. The run's own cards are tracked by message id
and swept by that list, and the sweep object is printed; the rigged die and the
overlay setting are restored in a `finally`.

## A spell book's pages and value

The three figures arrive from the Revised Rulebook and reach the Contents tab
and the equipment API only as read (docs/equipment/MODEL.md, "Figures the book
prints, and what is read without them"). GM seat with the Revised Rulebook
connected. The walk prints booleans and counts, never a page figure.

### Fixtures

- **Kept, `equipment/spellbook-item`**: a world item named for a spell book
  (it is recognised by name) holding two recorded spells of different levels.
  Found by the marker, else built; the spells are set through the Contents tab
  textarea, one per line with the level trailing.
- **The tables are the world's**: `spellBookPages`, `spellBookBlank` and
  `spellBookScribing` in the `equipment` document. When absent the walk runs
  the Rules tables import for the `equipment` document. "Absent" is a Judge's
  override written through the Ruledata Browser's `setOverride` with the field
  blank, never an edit of the imported layer; an override the run did not write
  fails the step by name.

### Steps

1. The import. *Observable:* each of the three tables holds one finite number
   and `citeOf` answers a page for each.
2. Open the book's sheet on the Contents tab. *Observable:* the Pages line
   shows the pages used and "of N" beside it, with the bar; hovering the used
   figure names the levels summed and hovering the capacity names the page read.
3. `api.equipment.spellbookValue(item)`. *Observable:* a number equal to the
   blank price plus the per-level value times the pages used, from the tables
   the step 1 read.
4. Override `spellBookPages.pages` with an invented number below the pages used.
   *Observable:* the capacity changes, the bar turns to its danger state, the
   capacity tooltip names the Ruledata Browser, and saving the spells warns
   with the used and capacity counts. Clear it; the imported figure returns.
5. The absent case. Blank `spellBookPages.pages` in an override. *Observable:*
   the Pages line shows the pages used alone, no capacity digit
   and no bar; the Pages title's tooltip is the page reference alone and the
   empty capacity span carries none; `pagesCapacity` answers null and
   saving the spells never warns. Create a second spell book and save a spell:
   its flag record holds the spell and no `pages`.
6. Blank `spellBookBlank.value`, then restore it and blank
   `spellBookScribing.perLevel`. *Observable:* `spellbookValue` is null in the
   first case; in the second it is null while the book holds a spell and the
   blank price alone once its list is emptied.
7. Open the book on the Player seat. *Observable:* the same Pages line.
8. Clear the run's overrides. *Observable:* none left, and the registry serves
   the imported figures again.

### Teardown

The kept item stays; the second book is swept by its tracked id and the sweep
object is printed. The overrides are cleared in a `finally`.

## The die a held weapon shows and rolls

A versatile weapon's melee die is the one answer `heldGrip` gives (MODEL, "One
answer says which die a melee swing deals"): the Rolls tab, the Equipment-tab
row and the Follower Card show it, and every roll sends its mode. The suite is
`tools/test-held-grip.mjs`; this walk is the part mocks cannot reach, the
cards the system posts and the tooltips.

### Fixtures

- **Kept, `equipment/held-grip`**: a `character` carrying one drawn weapon
  whose name is a weapon row the world imported that states a two-handed die
  (found by marker; built by `api.fixture`), with the actor's `styles` flag
  naming the two-handed style so the auto grip takes both hands, and no
  shield. Each run brings the weapon to shape first: drawn, `grip` flag
  cleared, no second weapon, shield or held light on the actor.
- **Kept, `equipment/held-grip-hireling`**: a hireling `character` with the
  same weapon and flag, for the Follower Card.

### Steps

1. Open the held-grip actor's sheet, Rolls tab. *Observable:* the weapon has
   one melee row (`wpn:<id>:atk:melee`), titled "…, two-handed", its line
   reading the row's two-handed die and a "No shield" tag; hover the die: the
   tooltip names the two-handed grip and the weapon-table row with its page.
2. Press that row, skipping the dialog. *Observable:* the chat card's damage
   formula is that same die (`api.equipment.heldGrip(actor, item).formula`),
   not the base die. The card is the run's: track it by id.
3. Cycle the grip control (Equipment tab) to one-handed, reopen the Rolls
   tab. *Observable:* the row reads the base die, no "two-handed" suffix and
   no tag; its tooltip names the one-handed grip. Press it: the card's damage
   formula is the base die.
4. Set the grip back to auto, then give the actor a second drawn weapon.
   *Observable:* the first weapon's row reads the base die (the auto grip
   yields to the other weapon) and rolls it. Remove the second weapon.
5. Equipment tab. *Observable:* the weapon's row line carries the die the
   Rolls row shows, with the same tooltip, in each grip of steps 1 and 3.
6. The item sheet's Rolls tab for the same weapon. *Observable:* the same
   single melee row and die; no second two-handed row is listed.
7. **The Follower Card** (hireling fixture, open on the Follower Card sheet).
   *Observable:* the weapon's attack row shows the two-handed die, tooltip
   naming the grip and the row's page. Press its die: the card posted by the
   system deals that die. Type a die into the row's editor: the row shows the
   typed die with the "set by hand" tooltip and a roll deals the typed die,
   not the two-handed one. Clear the editor's override.
8. Teardown. The sweep of the run's tracked cards is printed; the grip flag is
   cleared and the second weapon removed.

## Armour limits on abilities

### Fixtures

- **Kept, `equipment/thief-limit`**: a `character` carrying one imported
  ability whose cookbook id is a `def.skill.*` the class-builder table names
  (found by marker; built by `api.fixture`, then the ability added from the
  world's imported library), one light and one heavy armour item, and one
  shield. Each run brings it to shape first: nothing worn, the ability's
  imported limit row present.
- **A Judge's own ability**, tracked per run: a hand-made ability with one
  `limitation` row carrying its own `armourMax`, built through the row editor.

### Drive mechanics (learned live)

- The class-builder tables are read by Settings tab → Game Settings → ACKS II
  — Extras → Manage imports → Rules tables; the stamp on the abilities by the
  same run (`applyThiefLimitImport`) or Update Abilities. Confirm the stamp by
  reading the ability's `flags.acks-extras.extras.effects`: the row holds
  `gate.kind` and no figure.
- A Ruledata Browser override of `thiefLimits` is live: no re-stamp is needed.
- Worn & Wielded is drawn on the system's own character sheet only, into its
  Inventory tab (`.sheet-inventory`); the module's character sheet has no such
  section. Open it with the system's sheet class from
  `CONFIG.Actor.sheetClasses.character`.
- A client-only blank cannot be an empty table at priority 30: any override
  layer reads as the Judge's own to `armourLimitSource`. To see the blank on a
  world that holds the import, without clearing the world's tables,
  re-register each layer that holds `acks.classBuilder` as a copy with no
  `thiefLimits`, and register the original layer objects again at teardown.
  The registry lives in this page's memory, so nothing reaches the world.

### Steps

1. Wear the heavy armour. *Observable:* the system sheet's Inventory tab
   lists the ability as limited in its Worn & Wielded header; hover the
   status: the tooltip names the page the figures were read from.
2. Wear the light armour, no shield. *Observable:* the advisory is gone.
3. Add the shield. *Observable:* the ability is listed again exactly when the
   imported table states the shield rule.
4. Override `thiefLimits` in the Ruledata Browser to a different rung.
   *Observable:* the header follows with no re-import, and its tooltip now
   says the figures are the Judge's.
5. Clear the override, then clear the class-builder tables. *Observable:* the
   ability reads as undecided, the header lists none and its tooltip is the
   page reference of the armour limits alone.
6. Open the Judge-own ability's limitation row in the row editor, choose a
   rung and tick the shield box. *Observable:* the row keeps the editor's
   figures after a re-render, an imported row opened and closed without
   touching the gate fields stays on the table.
7. Teardown. The run's tracked documents are swept by ledger; the override is
   cleared.

## A weapon with no damage formula (unwalked)

Nothing writes a die for a missing formula, and the first attack asks for one
(MODEL, "Design rules"). Offline: `tools/test-weapon-damage-blank.mjs` and the
`prepare` case in `tools/test-attack-damage-formula.mjs`.

### Fixtures

- **Kept, `equipment/blank-damage-actor`**: a `character` the Player seat owns,
  with a positive attack throw, holding a `weapon` whose
  `system.damage.base.formula` is `""`. Built by `api.fixture`; each run's
  first step writes the formula back to `""` and drops
  `flags.acks-extras.named` and `.pristine`.

### Steps

1. Named and blank. With the named overlay on, open the weapon's item sheet
   (GM seat) → Make named; ladder `damage,hit`, unlocked 1. *Observable:*
   `flags.acks-extras.named.base.damage` is `""`, Record → Damage is blank,
   and no `1d6` appears anywhere on the item.
2. The first attack asks. From the Player seat, attack with the weapon from
   the character sheet's Equipment tab (or
   `actor.makeAttackThrow({item, attackType: "melee"})`). *Observable:* a
   window titled *Damage formula: <weapon>* opens before the system's attack
   dialog, with a resize corner, and nothing has posted to chat.
3. A bad answer. Type `sword` and press Save and attack. *Observable:* a
   warning naming `sword`, the window opens again, nothing is written.
4. The answer saves. Type `1d8`. *Observable:* the system's attack runs;
   `system.damage.base.formula` reads `1d8+1` and
   `flags.acks-extras.named.base.damage` reads `1d8`; a hit's card rolls
   `1d8+1`.
5. Asked once. Attack again. *Observable:* no prompt; the attack runs at
   `1d8+1`. Raise unlocked to 2 from the GM tab. *Observable:* damage still
   reads `1d8+1` (the second rung is hit), never `1d8+1+1`.
6. Cancel rolls nothing. Reset the fixture (first step of the run), attack,
   and close the prompt. *Observable:* no attack dialog, no chat card, and the
   formula is still `""`. Arm a `createChatMessage` counter for this step; it
   reads 0.
7. A layer over a blank. Reset, then give the weapon a masterwork damage tier
   (`api.equipment.setMasterwork(item, "weaponToDamage")`). *Observable:* the
   formula stays `""` (no bare `+1`), and an attack asks; answering `1d6`
   writes `pristine.damage` `1d6` and the formula `1d6` plus the tier's
   figure.
8. The Follower Card's Add attack makes a weapon with a blank formula, and its
   first attack asks.

### Teardown

The kept actor stays, reset to a blank formula with no named or pristine
record. Nothing else is written.

## A container's retrieval side (unwalked)

### Fixtures

- **Kept, `equipment/retrieval-carriers`**: a `character` actor with three plain `item` documents named as three carriers of the imported page's two lists (one from each, and one on neither), found by marker; built by `api.fixture`. Each run annotates them fresh: clear `flags.acks-extras.gear` first, so no held access survives.
- A disposable `gearAccess` Judge override (a Ruledata Browser edit of the `retrieval` table), cleared at teardown.

### Steps

1. With the Revised Rulebook imported, run the **Annotate Equipment (RAW profiles)** macro (ACKS Extras Macros compendium) on the three items. *Observable:* each listed carrier's `gear.access` holds the side its list gives; the unlisted one holds none.
2. Open each on the item sheet, Construction tab, Access row. *Observable:* the select shows the stamped side or "Unset"; hovering the row names the page the lists were read from.
3. Override the `retrieval` table in the Ruledata Browser (Settings tab → Game Settings → ACKS II — Extras → Imported Rules Tables → Open Ruledata Browser), moving a word to the other side, then clear the item's flag and annotate again. *Observable:* the stamp follows the override; the row's tooltip says the lists are the Judge's.
4. Clear the override and the imported `gearAccess` document, clear the flag and annotate. *Observable:* no `gear.access` is written on any of the three, the select reads "Unset", the tooltip names the page alone, and nothing throws.
5. Pick a side by hand on the unlisted item. *Observable:* it stays after a re-render and a second annotate.
6. Teardown. The run's tracked documents are swept by ledger; the override is cleared.

## Equipping a stack of weapons

Walked by `tools/live/equipment-weapon-stacks.mjs`: steps 1, 2, 3, 5 and 6, a
delivery that folds into a resting row, and the equip and the put-away as a
plain update from the Player seat. Step 1's item-sheet control and step 4 are
unwalked, and steps 7 to 9 are not in the walk: a scripted check reaches step 9
by calling the character sheet's `_onDropItem({ target }, drawnRow)` with the
resting row's element under `[data-drop="loose"]` as the target, which drives
the drop handler and not the pointer drag. The walk's fixture carries a blade and a pack of invented names; its
packed case uses the same row, stored and taken out, and no second marker.

### Fixtures

- **Kept, `equipment/weapon-stack`**: a `character` actor found by marker, built by `api.fixture`, owned by a real player seat. Each step asserts its shape first: one resting `weapon` row named for the sword holding quantity 3, no other row of that name; rebuild it when a walk left it otherwise. A second row in a carried container is built for step 3 and carries `equipment/weapon-stack-packed`.

### Steps

1. As the player, click Draw on the sword row holding 3 (the EQP cell on the character sheet, and again from the item sheet). *Observable:* two rows, a resting one holding 2 and a drawn one holding 1 in the slot; never a drawn row of 3. Hovering the resting row's ×2 names the count; the drawn row of 1 prints none.
2. Click Draw twice quickly on a fresh row of 3. *Observable:* the same two rows as step 1, the second click taking nothing; the sum of both rows is 3.
3. Repeat step 1 with the stack inside a carried container, then with it loose. *Observable:* the resting remainder sits in the same container as the stack it came from, and the drawn row is placed as an unstow of a drawn item is. The packed and the loose case are walked apart, since the unstow rides the same write.
4. Draw a stack where a placement veto applies (a hand already full). *Observable:* the veto message shows and the row still holds 3 with no second row.
5. Put the drawn sword away. *Observable:* the drawn row folds into the resting row, which holds 3 again, and one row remains.
6. Throw a drawn sword from a stack of 3 and recover it. *Observable:* the recovered row folds into the resting row; the count is 3.
7. From a script on the Player seat, equip the sword row of 3 and unequip it in the next statement, without awaiting between them (`row.update({"system.equipped": true}); row.update({"system.equipped": false})`), then wait a second. *Observable:* one row holding 3, unequipped; no drawn row remains. The unequip is held while the divide lands and issued after it.
8. From a script, equip the row of 3 and wait a second, then run `await row.update({"system.equipped": false}); await row.update({"system.equipped": true})` on the drawn row and wait a second again. *Observable:* a drawn row holding 1 and a resting row holding 2, the sum 3; never a drawn row of 3. The equip is held while the fold lands and divides the whole stack when it is issued.
9. Drag a drawn sword onto its own resting row in Carried (character sheet → Equipment tab → Carried). *Observable:* one row holding the whole count of 3; neither row is deleted.
10. Teardown. The run's tracked documents are swept by ledger; the kept fixture is restored to one resting row of 3 for the next walk.

## The Inherited row's fighting style

Walked by `tools/live/equipment-inherited-style.mjs` on the GM seat, with
`proficiencyEnforcement` set to on for the run and put back.

**Fixtures** (kept, found by marker): `equipment/inherited-style-classless` and
`equipment/inherited-style-classed`, characters each holding an equipped weapon
and an equipped armor-type shield (`system.type` `shield`). The classed one is
reset to no class and applied again at the step's start; the class is found at
run time among the library's non-stub classes by a training effect that grants
the weapon-and-shield style. A world with none stops the walk blocked.

| Step | Do | Observable |
| --- | --- | --- |
| 1 | On the classless character, open the weapon's item sheet, Effects tab | The Inherited row's label is the style's lang string (the id appears on no row), its detail reads Untrained, its source tag reads the no-class string and not the plain Class tag |
| 2 | Open the class picker on the class (the route a dropped class takes), press Apply | The picker closes and the class ledger names the class |
| 3 | On that character, open the weapon's item sheet, Effects tab | The row's detail reads Trained and its source tag is the class's own name, not the plain Class tag |

Drive mechanics: a mandatory style (single, missile) reads trained with no class
naming it and falls to the plain Class tag, so the walk uses weapon plus shield.
A damage-bonus election dialog the apply raises is answered through its OK
button.

## Weapon sets

A character's melee and ranged sets, the two gestures that switch them, and the
costs read off RR p. 294 and RR p. 111 (MODEL, "Weapon sets"). Walked by hand or
by a scratch driver through the capture driver; no walk script is kept.

### Fixtures

- **Kept, `equipment/weapon-sets-fighter`**: a `character` owned by a real
  player seat, carrying `QA WS Sword` (one hand), `QA WS Shield` (an
  armour-type shield), `QA WS Bow` (needs both hands) and a stack of three
  `QA WS Javelin`. Its melee set is the sword and shield, its ranged set the
  bow. Each step asserts the shape it needs first: which set is in hand, no
  item marked away, no status effect on the actor.
- **Kept, `equipment/weapon-sets-specialist`**: a `character` holding the
  library copy of Fighting Style Specialization (`def.prof.fightingStyleSpecialization`)
  after Update Abilities, and the same three weapons with both sets saved. A
  copy whose effects lack the two `swapWaiver` rows is replaced from the
  library at the step's start.
- The Revised Rulebook connected on the Judge's seat
  (`acksExtras.importer.connectBookUrl("rr", <path>, {remember: false, bridge: false})`).
  Step 1 needs the `equipment` tables not yet imported, or a world whose
  `weaponSwitch` table was cleared from the Ruledata Browser; a world that holds
  it starts at step 2.

### Drive mechanics (learned live)

- The importer's api lands some seconds after `ready`; poll for
  `acksExtras.importer.cookbookImportTables` before calling it.
- The plan's api is `acksExtras.equipment.{weaponSets, activeSet, rememberSet,
  setSlot, planSwitch, switchWeaponSet, pickUp}`. A plan step names itself in
  `step`, not `kind`.
- A condition that forbids moving is found as the `CONFIG.statusEffects` id
  matching `/grab/`, toggled with `actor.toggleStatusEffect(id, {active})`.
- A shield in hand carries no `hand` flag; tell it by `system.equipped`.
- Report keys, booleans and counts from a scripted step, never a cost's text:
  the cost is the Judge's book's.
- A page the import recorded reads `RR p.294`, with no space, beside the shipped
  `RR p. 294`: match a tooltip's page with `/RR p\.\s*\d+/`.
- The module sheet's controls: `[data-action="weaponSetSwitch"][data-set][data-gesture]`,
  `[data-action="weaponSetRemember"]`, `select[data-weapon-set-slot]`, and
  `[data-action="pickUpItem"]` on a gear row; the grip cell is
  `[data-action="gripMenu"]` on the rail, and its menu is
  `.acks-extras-frame__menu`. A scripted click on the grip cell in the first
  seconds after the sheet opens, or just after a switch, has opened no menu more
  than once, with the cause not found (registered); the sheet re-renders itself
  up to about two seconds after it opens. Give it a few seconds, and click again
  where no menu is drawn.
- Core's sheet: the strip is `.sheet-inventory .acks-equipment-wset`, one
  `.acks-equipment-wset__set` per set (`is-active` on the set in hand), its
  buttons named by their first text node; an away row carries
  `.acks-equipment-away` and its Pick up is the row's `.acks-equipment-wset__btn`.
- A started combat for step 5: `Combat.create({scene: null, active: true})`, a
  combatant `{actorId}`, then `startCombat()`; track the combat and the card,
  and delete the combat at the step's end.

### Steps

1. Before the import, read `switchCost(step)` for every step in
   `SWITCH_STEPS` (`scripts/equipment/switch-costs.mjs`). *Observable:* every
   one is null, and the fighter's sheet (character sheet → Equipment tab →
   Weapon sets) shows both buttons with no total, each with the page reference
   as its tooltip.
2. Judge: run Import Tables (equipment). *Observable:* no error; the sheathe-and-
   draw, drop, pick-up and ready-shield steps each answer an `ACCESS_COSTS` id;
   a bare sheathe stays null; `citeOf("equipment", "weaponSwitch")` names a
   page.
3. Judge: run Update Abilities for the specialization alone
   (`cookbookUpdateAbilities({only: new Set(["def.prof.fightingStyleSpecialization"])})`).
   *Observable:* its library copy carries two `swapWaiver` rows, weapon and
   shield, each read as waived; `switchWaivers(specialist)` answers both, each
   naming the ability and a page.
4. As the player, with the melee set in hand, hover and read the ranged set's
   two buttons. *Observable:* "Sheathe and draw" lists a sheathe-and-draw step
   naming the sword and the bow and a step slinging the shield; "Drop and draw"
   lists a drop step naming both weapons and the same shield step; each total
   is a number of actions; each step names its page.
5. Click "Drop and draw". *Observable:* the bow is in hand, the sword's row is
   tagged On the ground with a Pick up button, the shield is unequipped, and
   Load drops by the sword. Out of combat a notification names the set and the
   total; with the fighter in a started combat a public chat card lists the
   steps.
6. Hover "Sheathe and draw" back to melee. *Observable:* the steps are a sheathe
   (blank), the shield readied, and a pick-up of the sword; the total is blank.
   Click it; the sword is picked up and in hand with the shield.
7. Put a javelin from the stack of three in the ranged set's main slot and
   switch to it. *Observable:* one javelin drawn, two still carried; switching
   back folds it into a stack of three and the slot still names the stack.
8. Read the specialist's plan to the ranged set. *Observable:* the covered steps
   are free, each naming the ability and RR p. 111; the total reads Free.
9. Put the grabbed status on the fighter. As the player, switch. *Observable:*
   refused with the condition named, nothing moved. As the Judge, switch.
   *Observable:* a warning, and the switch goes ahead.
10. From the grip cell's menu (the module sheet's right rail), pick the other
    set's entry. *Observable:* one entry per gesture, each labelled with the set
    and what it draws, carrying the same cost tag as the row's button and a
    page in its tooltip; picking one makes the same switch.
11. On the melee set's Main list pick another weapon. *Observable:* the set
    stores it and the sheet stays open (the select writes the set, not the form).
12. Open the fighter's core sheet as the player. *Observable:* Worn & Wielded
    carries a line per set, the one in hand marked In hand, the other with both
    buttons, each with a total and a page in its tooltip. Press Drop and draw:
    the redrawn sword row is tagged, has a Pick up naming a page and no Draw
    control; Pick up gives the Draw control back.
13. Unequip everything on the fighter and reopen core's sheet. *Observable:* the
    strip still shows, neither set in hand, each with both buttons; Sheathe and
    draw to melee puts the set in hand. A character with no set saved (a
    throwaway actor, tracked and swept) shows no strip.
14. With a weapon dropped, run the Recover Thrown Weapons macro (ACKS Extras
    Macros compendium) with the fighter's token selected. *Observable:* the
    weapon is carried again and one card names it; run again, an info notice
    says there is nothing thrown or dropped.

### Teardown

Both fixtures stay. Remove the status effect step 9 put on, and leave a set in
hand with nothing marked away. A chat card a step posted is the run's: delete
it by its id.

## Blank figures and their page

A figure the module cannot read shows blank, and its tooltip is a page
reference alone (MODEL, "Figures the book prints, and what is read without
them"). Walked by hand from a GM pane; no walk script is kept. A world that
imported everything holds every figure, so each fixture below makes one blank
on purpose.

### Fixtures

All kept and found by marker:

- **`equipment/b15-container-no-size`**: a world `item` with
  `flags.acks-extras.gear.holds: true` and no `capacity`, made by hand.
- **`equipment/b15-imported-container-no-size`**: a copy of a library
  container that keeps its `cookbook` flag, with `gear.capacity` deleted.
- **`equipment/b15-weapon-no-row`**: a world `weapon` whose name matches no
  weapon grid row, with `system.damage.base.formula` set to "" (core fills a
  new weapon's die with 1d6, which reads as declared on the item).
- **`equipment/b15-layers-unstated`**: a world `weapon` with
  `flags.acks-extras.masterwork.tier` and `flags.acks-extras.silvered` set. Its
  lines read blank only on a world where the silver and masterwork variations
  are not imported.
- **`equipment/b15-holder`**: a `character` on the module sheet
  (`flags.core.sheetClass` `acks-extras.AcksCharacterSheet`) carrying a copy
  of the hand-made container and a copy of the library's Sword. A maneuver row
  is listed only for a weapon an actor carries, with the Special maneuvers
  overlay on.

### Drive mechanics (learned live)

- A hover is `el.dispatchEvent(new PointerEvent("pointerenter"))`, then read
  `#tooltip`'s text after about a second, then `game.tooltip.deactivate()`. It
  works with the pane hidden; the canvas errors a hidden pane logs come from
  its 0×0 size.
- A tooltip from the import's own cite is spelled `RR p.129`; one the module
  ships is spelled `RR p. 129`. The two spellings tell the paths apart.
- Embedding a world item's copy: `delete data._id` before
  `createEmbeddedDocuments`. A `-=_id` key fails validation.
- A maneuver blank on a world that imported the tables: import
  `scripts/lib/tables.mjs` in the page and call `registerTable({id:
  "equipment", tables: {<table>: {...getTable("equipment", <table>), <field>:
  ""}}}, {priority: PRIORITY.OVERRIDE})`. A blank override field reads as not
  imported. It lives in that client only, and a reload drops it. `getTable`
  answers the merged table, so a second call carries the first call's blank.

### Steps

1. The hand-made container's sheet. *Observable:* the Details tab's Capacity
   label and the Contents tab's capacity line each hover the shipped page.
2. The imported copy's sheet. *Observable:* the Capacity label hovers the
   page its own `cookbook.cite` names, in the import's spelling.
3. The holder's sheet → Equipment tab. *Observable:* the container's row reads
   the load alone, and its load line hovers the shipped page.
4. The weapon's sheet. *Observable:* the Rolls tab's attack row reads its
   throw with no die and hovers the weapon grid's page, and the Details tab's
   weapon type, class, size and grips hover the same page.
5. Where the layers are not imported, the layered weapon's Details tab.
   *Observable:* the Silvered and Masterwork lines show no amount, and each
   label hovers its own layer's page.
6. The holder's sword → its sheet → Rolls tab, with one maneuver field blanked
   by an override (above). *Observable:* that maneuver's row shows no figure,
   keeps its save line and hovers the page of the table the field is in. No
   tooltip shows a lang key.

### Teardown

All fixtures stay. Before reuse, step 4 checks that the weapon's die is still
blank. Step 6 ends with a reload, which drops its override.
