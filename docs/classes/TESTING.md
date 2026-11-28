# Classes — live-test recipe

Format per docs-doctrine: fixtures → steps → observable → teardown. Server and
driver mechanics are `C:\Proj\acks-rules\TEST_ENVIRONMENT.md`.

## Fixtures

- A disposable `acks-extras.class` Item, and a disposable `acks-extras.race`
  Item.
- A disposable `character` actor to apply them to.

## Core drive mechanics (non-obvious, learned live)

- **A class with no `system.levels` rows is a STUB, and `applyClass` refuses
  it silently** — it returns `{applied: false}` with no throw and no
  notification worth noticing. `system.isStub` is the gate. Give the class at
  least the level rows you mean to apply before anything else; a scripted test
  that skips this reads as "apply is broken".
- **`applyClass(actor, classItem, {confirm: false})`** is the scripted route.
  The default opens a confirmation dialog listing every field it would change,
  and awaits it — a script that omits `confirm: false` hangs.
- **The class item's save bands use `blast` and `spells`; the character uses
  `breath` and `spell`.** `BOOK_TO_RELEASED_SAVES` maps between them. Writing
  a band with the CHARACTER's key names silently stores nulls, and the applied
  saves come out unchanged — which reads as apply not working.
- Save and attack bands are `{minLevel, maxLevel, …}` on input and read back
  as `{min, max, …}`. Both are selected by `lib/tables.mjs`'s `bracketRow`,
  which returns **null** outside every band rather than clamping to the last
  one — assert the null, it is the behaviour that keeps a 9th-level character
  off a 4-level table.
- `registry.classForActor(actor)` answers only after a successful apply; it
  reads the applied ledger flag, not `system.details.class`.
- **The Scores Generator has no button on the released system's character
  sheet** — `generateScores` is a registered sheet action with no control
  rendered for it in the 14.0.1 build. Drive it the way the action would:
  `sheet.constructor.DEFAULT_OPTIONS.actions.generateScores.call(sheet, new
  PointerEvent("click"), null)`. Hunting for the button reads as the app being
  gone. The extras character sheet renders one on its Stats tab
  (`[data-action="generateScores"]`), opening the same core window.
- **The Scores Generator drives from its own controls, and a player seat
  finishes it end to end.** Each attribute row carries three
  `[data-action="rollScore"]` buttons whose `data-formula` names the die
  (`3d6`, `4d6kh3`, `5d6kh3`) and `data-score` the attribute; the rule's
  budget greys the dice it no longer allows. `select[name="acks-class"]`
  holds a compendium uuid per class; `[data-action="rollTemplate"]` fills
  `input[name="scores.template"]` and offers `select[name="acks-template"]`
  options bracketed by their die range; `[data-action="rollGold"]` fills the
  gold; `button[type="submit"]` (Save) applies class, template gear, awards
  and scores to the actor and closes the window with no further dialog. The
  rolled scores survive a class change; the window's id is the core `app-N`,
  not a named one.
- **A GM seat may open the Scores Generator already unlocked.** The Judge
  override is remembered on the user document (`chargenJudgeUnlock`), so a
  Gamemaster who ticked it once sees every formula free and the package menu
  open, and the campaign's rule never binds. To see the rule bind, drive the
  page from a player seat that owns the actor. Unticking the box instead writes
  to a world document you did not create. The score buttons key Will as `wis`.
- **A score roll posts a chat card whose `rolls` array is EMPTY.** `AcksDice`
  renders the total into the message HTML, so the die that was actually thrown
  is read as `.dice-total` out of `message.content` — `message.rolls[0].total`
  is `undefined` and, read as a number, silently answers every comparison
  false. This is the only way to tell a raised score from a natural one.
- **Rolling in a loop outruns a 45 s scripted budget.** Each roll awaits a
  chat message; do a handful of attempts per call and carry the state on
  `window`, or the call times out mid-loop and leaves the page half-driven.
- **Drive a sheet edit through its input, never `item.update`.** Set the
  input's `value`, dispatch `input` and `change`, then blur: that is the path
  submitOnChange takes, through `_processFormData`. A scripted `item.update`
  never touches the form, so it passes on a sheet that loses data on every
  edit. The fields at risk are those no input renders — read them off the
  template's `name=` attributes against the data model, since the list moves
  whenever the template does. Select a row control by its `data-action`,
  `data-array` and `data-index`, never by its tag.

## Steps

1. Open the class sheet and the race sheet.
   *Observable:* `ClassSheet` / `RaceSheet`; the class sheet says it has no
   progression rows yet rather than offering an empty Apply.
2. Give the class four level rows, two save bands and two attack bands.
   *Observable:* `system.isStub` flips to false.
3. `registry.saveBandAt(cls, 1)` and `(cls, 3)`; the same for
   `attackBandAt`.
   *Observable:* level 1 selects the 1–2 band, level 3 the 3–4 band, and a
   level past the last band returns null. Type a page in the sheet's **Cite**
   field: `acksExtras.lib.tables.citeOf("acks.class.<key>", "saves")` answers
   it, and answers null once the field is emptied (the browser row is
   `docs/location/TESTING.md` step 5).
4. `applyClass(actor, cls, {level: 3, confirm: false})`.
   *Observable:* the returned `update` names every field it wrote, and on the
   actor: `system.saves.blast.value` carries the band's `blast` number,
   `system.saves.spell.value` its `spells` number, `system.attack.throw` the
   attack band's throw, and `system.details.{level,title,xp.next}` the level
   row. `registry.classForActor(actor)` now names the class.
5. Level-up and chargen: `openLevelUp(actor)` and `reopenChargen(actor)`.
   *Observable:* each opens its wizard and, on completion, changes only the
   fields its summary listed.
6. With the campaign on the standard generation rule, open the Scores
   Generator and roll the 5d6 formula until the chat card's `.dice-total`
   comes up under the floor that formula carries; reset and re-roll between
   attempts.
   *Observable:* the score box holds the floor, and the box beside it states
   the modifier rather than standing empty. Then submit: the actor stores the
   floor and the modifier its own data model computes, because the modifier
   box is disabled and carries no key into the submitted form.
7. Give the class a `damageBonus` ladder (`system.ladders`, one rung at
   level 1) and `applyClass(actor, cls, {level: 1, confirm: false})`; then
   re-key it `electedDamageBonus` and apply again.
   *Observable:* the bare key writes both `system.damage.mod.melee` and
   `.missile` with no prompt; the elected key opens the Damage Bonus prompt
   offering melee or missile, writes only the chosen side, and stores
   `flags["acks-extras"].classes.damageBonus` — a third apply does not ask.
8. **An edit or a row control keeps what the rows do not show.** Fixture: a
   class whose rows carry fields no input renders — two templates with `sp`
   and `alt`, items with `skinName` and `cost`, abilities with `name`, `role`
   and `choice`; a fixed award's `choice`; two ladders whose rungs carry
   `outcome`; a tradition's `spellList`; a `templates`-sourced path with
   `options` — and a race with two value rungs, one holding two powers, and a
   trait with `html`. On the class: change Maximum Level; click the languages
   **+**; type into template 0's name and, before it saves, click that
   template's ability **+**; delete its first ability; add a rung to ladder 0;
   delete ladder 1; change Maximum Level again. On the race: change HP after
   9th; delete rung 0's first power.
   *Observable:* after every step each of those fields reads back from
   `item._source.system` as stored, and each outer list keeps its other rows
   (both templates, both race rungs, ladder 1 until its own delete). The typed
   name survives the **+**; the ability that moves into index 0 keeps its own
   `role` and `choice`. The languages row is empty (`null`), never
   `[object Object]`, and `grantLanguages(character, class)` (from
   `scripts/classes/languages.mjs`, imported in page context) with the row
   still empty grants no tongue called "null".

## The constructor sheet's edge

Fixtures: the class and race above, a disposable `ability`, a disposable
`weapon` and a disposable `spell`. A drop is scripted by dispatching a
`drop` `DragEvent` whose `DataTransfer` carries `{type: "Item", uuid}` on
the zone; a row zone inside a list zone must fire the handler ONCE (count the
notices). A module script edited on disk is picked up only by
`fetch(path, {cache: "reload"})` followed by `location.reload()`; a
re-render alone keeps the old module.

10. **Name first.** Fixture rows with a resolvable ref, an unresolvable one
    (`def.missing`) and, on a template item, `name:Staff`.
    *Observable:* the resolvable row shows the document's name as an
    `a[data-action="refOpen"]`, and clicking it renders that document's
    sheet; the unresolvable row carries `.acks-extras-classes-refname--unresolved`;
    the `name:` row shows "Staff" as text with no mark. No raw
    `ACKS-CLASSES.` key anywhere on any tab.
11. **Every drop route.** Ability on the awards legend → a fixed award is
    appended at the last level listed; on a listed-options choice row → its
    `choice.refs` gains the ref once (a second drop adds nothing); on a
    fixed award row → that row's `ref` and `name`. Weapon on a template's
    header → an item row `{name, qty: 1, ref: uuid:…}` appended; on an item
    row → that row filled; spell on a spell row → `{name, uuid}`; ability on
    the template → an ability row appended. Weapon on an award row, and the
    class item on a template → one notice naming what the list takes, and
    nothing written. Ability on the skills list twice → one row. Dispatch a
    `dragover` on a zone's legend → the zone carries
    `acks-extras-classes-dropping`; a `dragleave` whose `relatedTarget` is
    outside the sheet clears it.
12. **Confirm before a compound delete.** Click the ladder's delete
    (`button[data-action="rowDelete"][data-array="ladders"]`): a DialogV2
    opens naming the control ("Remove a ladder") and asking; **No** keeps the
    ladder and closes the dialog, **Yes** removes it. The dialog's buttons
    are reachable in a hidden pane through `document.querySelector("dialog")`.
13. **The training editor.** On Overview, type `sword, bow` into
    `training.weapons`: the class gains one effect named
    "<class> Training" with one `add` change on `flags.acks-extras.weaponProf`
    valued `sword,bow`, `transfer: false`, no `minted` flag. Choose an
    armour rung and type a style: the same effect gains the two changes.
    Change the hit die: the effect count is unchanged. Stamp the effect
    `flags.acks-extras.minted: true` by hand and edit the weapons again: the
    stamp is gone. Blank all three: the effect is deleted.
14. **A path option's list is split.** On Paths, type `dagger, sling` into an
    option's weapons and ` twoHanded , ` into its styles; leave another
    option's styles blank. *Observable:* `training.weapons` reads
    `["dagger", "sling"]`, styles `["twoHanded"]`, the blank one `[]` — never
    `["dagger, sling"]` or `[null]` — and `pathTrainingChanges(system,
    {group: option})` (from `scripts/classes/paths.mjs`, imported in page
    context) yields the joined tokens.
15. **Captions over their columns.** For every `.acks-extras-classes-caps`
    row, compare each caption cell's left edge with the same cell of the first
    data row of the same grid modifier; the drift is at most 2 px at a 700 px
    sheet width. The race rung's XP cost and maximum level inputs are at least
    4 em wide.
16. **The race sheet.** An ability dropped on the traits list twice → one
    trait; a weapon there → one notice and no row; the rung's delete asks
    ("Remove a racial value rung"), and **No** keeps it.

## Template packages

Fixtures: a disposable class Item with two template rows — one whose items
name a base the world holds by a SHORT name (create a disposable `weapon`
named `Staff`; the row prints "staff tipped with a jade bead"), one naming
gear the world does not hold. A disposable character.

1. `acksExtras.classes.templates.materializeTemplates(cls)` (or the sheet's
   **Build packages** button on the Templates tab).
   *Observable:* one bundle Item per row; `system.templates[i].bundle`
   filled; a `<Class> Templates` RollTable, formula 3d6, ranges matching the
   bands; the materialized entries GONE from the row arrays; every created
   document beside its class — this sidebar fixture's bundles in the sidebar
   under `Class Templates / <Class>`, its shared skins and copies under
   `Class Templates / Shared`.
1a. **Open the bundle's Contents tab.** *Observable:* the proficiencies are
   listed under Abilities and the eye icon opens each as its own editable
   item. An empty Abilities group is the cold-library failure below.
1b. **Where a definition lives.** Proficiencies and bases resolve out of the
   pack INDEX when the library is cold. A definition on a library shelf is
   LINKED (the bundle row carries the import's own uuid), and so is a base an
   entry names plainly; a base under a printed descriptor or price is skinned
   into a shared copy on the class's side (step 1d); a definition in a foreign
   compendium is copied. *Observable:* the bundle's abilities
   open as editable documents wherever they sit; nothing is left on the row
   except what genuinely resolved nowhere. A name nothing defines stays on
   the class row, printed, and is named in `report.unresolved`; re-run
   materialize after importing the real definition and it is picked up.
1c. **A class on a shelf.** Repeat step 1 on a class the importer put in
   "ACKS Cookbook — Item" (one holding template rows).
   *Observable:* its bundles are in that pack under `Class Templates / <Class>`,
   its skins and copies under `Class Templates / Shared`, its table in "ACKS
   Cookbook — RollTable" under `Class Templates`, and the sidebar gains
   nothing; a lined book's class (Dolmenwood, By This Axe) lands on its own
   line's packs. Delete the package documents by id afterwards — they are the
   run's fixtures too.
1d. **A kit two classes share.** Fixtures, kept, found by `flags.world.fixture`
   (`api.fixture(marker, kind, data)`), all in the sidebar so Remove Imports is
   not in play: `classes/kit-share-flask` and `classes/kit-share-tunic`, two
   invented `item`s named "Kitshare flask" and "Kitshare tunic" with no
   importer stamp; `classes/kit-share-a` and `classes/kit-share-b`, two
   `class` Items each with one template row printing "kitshare flask" and
   "mossy kitshare tunic" (B may print "3 kitshare flasks"). Materializing
   empties a row's `items` and detaching writes the bundle's entries back, so
   a kept class is not reusable as left: the walk starts by asserting each
   class's row prints its two entries and its `bundle` is empty, and where it
   does not, writes `system.templates` back to that shape.
   a. `materializeTemplates(A)`, then `materializeTemplates(B)`.
   *Observable:* both bundles' `itemList` carry the flask base's own uuid, with
   the quantity the row printed; exactly one Item carries a `templatePart.key`
   naming the tunic, named "Mossy kitshare tunic", filed in
   `Class Templates / Shared`, with no `classUuid` or `classKey` on the flag;
   both bundles link that one uuid; B's report `created` names its bundle and
   no skin.
   b. Run both again.
   *Observable:* `created: []` on both, and still one tunic skin.
   c. `detachTemplatePackages(A, {deleteDocuments: true})`.
   *Observable:* A's bundle and table are gone and the tunic skin and the
   flask base are not; B's package still expands the tunic.
   d. Apply B's template to a disposable character.
   *Observable:* the tunic and the flask arrive once each (the flask at B's
   quantity) and nothing is reported missing.
   e. Class sheet → Templates tab → the row's Detach button on B (then the same
   through `detachTemplatePackages(B)`).
   *Observable:* B's row `bundle` is empty and `items` prints the flask at B's
   quantity and the tunic with its `skinName`, with nothing lost; applying the
   template to a disposable character grants the flask and the tunic once each,
   as in d.
   f. Drag B's bundle document from the sidebar (or its shelf) onto B's row.
   *Observable:* `bundle` is set and the row's `items` is empty (the entries it
   carries were stripped, not left printed beside it); applying the template
   grants each once, not twice.
   g. A spell on an imported shelf: a template row printing the name of a spell
   held only on a library shelf (no sidebar copy, no uuid on the row), with no
   bundle; apply it to a disposable character.
   *Observable:* the spell arrives and is not in `report.unresolved`.
   Teardown: `report.created` holds names, not ids, so each id is read where
   it lives and passed to `api.track` the moment it is read: the class's
   `system.templates[0].bundle`, its `system.templateTable`, and the tunic
   row's `uuid` in the bundle's `itemList`. Then `api.sweepTracked()`; the four
   marked fixtures stay.
2. Open the first row's bundle → its staff item.
   *Observable:* `type === "weapon"` (the reported bug — assert the type, not
   that the code ran), name is the printed descriptor, `flags["acks-extras"]
   .skin.baseName === "Staff"`.
3. The second row's gear.
   *Observable:* an entry nothing can type stays printed on the row and is
   named in `report.unresolved`; no bundle document is minted for it.
3a. **Run materialize a SECOND time with nothing else changed**, on a class
   whose package still holds a genuinely-undefined proficiency.
   *Observable:* the entry is still on the row and still named in
   `report.unresolved`; nothing is created.
4. Repair-once: hand-edit a bundle whose row still names a spell no document
   answered for, re-run `materializeTemplates` and `importTemplatePackages()`
   (importer side).
   *Observable:* the edited bundle untouched, counted in `skippedEdited`;
   nothing duplicated (idempotence).
5. Generate a character from the repaired template (Scores Generator, and the
   picker's opt-in package).
   *Observable:* the character's staff is a `weapon` and equips from the
   sheet; the chat card lists the bundle's contents; coin arrives per the
   row's `gp`/`sp`.
5a. A class holding no template rows: a disposable `class` item with an empty
   `system.templates`, chosen in the picker with *Show all classes* on.
   *Observable:* the template box offers only "no starting package" and its
   hint is the generator's no-packages sentence, not the optional-package
   one; picking a class with rows brings the rows and the optional hint back.
6. The DELETE path: delete one linked gear item, apply the template again.
   *Observable:* the missing name on the chat card's unresolved list,
   everything else lands. Delete the whole bundle and apply: the row falls
   back to its remaining entries (or grants nothing) without throwing.
6a. **`cookbookUpdateClasses()` is GLOBAL** — it rewrites `system` on every
   imported class whose cookbook id it recognises, with no way to scope it to
   one document. A fixture cannot claim an id one of the world's real classes
   already holds, so this step cannot be walked safely in a shared test world:
   run it in a scratch world, or accept it as untested and say so.
7. Importer Update survival: run `cookbookUpdateClasses()` on an imported
   class.
   *Observable:* `system.templates[i].bundle` re-derived (relinked) after the
   system rewrite, and the row arrays re-stripped — applying the template
   grants the package ONCE.
8. Core's own path: drag a bundle from its pack (or the sidebar) onto the
   character sheet.
   *Observable:* contents arrive via core's bundle-drop.
9. **An ability dropped on a template row.** Fixture: a disposable `ability`
   Item the importer never wrote (no cookbook id — a hand-made racial trait).
   Drag it onto a template's empty ability row, then onto the template's
   header row.
   *Observable:* the first drop fills that row's `ref` with `uuid:<its uuid>`
   and its `name`; the second appends a new `{ref, name, rank: 1}` row. The
   name renders beside the ref field. Scripted: dispatch a `drop` event with
   a `DataTransfer` carrying `{type: "Item", uuid}` on `[data-template-ability]`
   — the handler reads `getDragEventData`, so the synthetic event proves the
   routing but not the drag; finish with one real drag. Generate a character
   from the template afterwards: `grantRanked` resolves a `uuid:` ref through
   `findByRef`, so the hand-made ability lands as an owned copy.

### Base-vs-descriptor resolution (the whole point of a skin)

Build ONE disposable class whose single row prints the shapes that have gone
wrong, and assert the TYPE of each resulting document — a mis-typed weapon
looks fine until someone tries to swing it.

| Printed descriptor | Entry `ref` | Expect |
|---|---|---|
| `polished sword` | `def.weapon.sword` | `weapon`, base `Sword` |
| `Torches` ×6 | `def.equip.torch` | the base `Torch` itself, linked: no skin is made, and the bundle row carries quantity 6 |
| `war hammer carved with clan emblem` | `def.weapon.warhammer` | `weapon`, base `Warhammer` — NOT the carpentry `Hammer (small)` |
| `Feathered darts` ×5 | *(none)* | `weapon`, base `Dart` — resolved by name, plural |
| `Weighted net` | *(none)* | no document; kept printed on the row, named in `report.unresolved` |

*Also observable on every skin among them:* `flags["acks-extras"]` is present
and the base's importer stamp is not. A skin that keeps the base's importer
stamp answers ref lookups meant for the base.

9. **The importer half, without a book connected.** `parseEquipment` is
   exported, so the split can be driven directly:
   `const m = await import("/modules/acks-extras/scripts/importer/cookbook.mjs")`,
   then build a menu row `{name, ref, fold, foldStripped}` per imported gear
   item (`flags["acks-extras"].cookbook.id`, types weapon/armor/item,
   template parts excluded, sorted by name length descending) and call
   `m.parseEquipment(cell, menu, {})`.
   *Observable:* `polished sword and dagger` → TWO items, `def.weapon.sword`
   and `def.weapon.dagger`; `wool tunic and pants` → ONE
   (`def.equip.tunicAndPants`); `Torches` → `def.equip.torch`.
### Combat training reaches the CHARACTER, not just the class

The class document has always carried the training as an ActiveEffect. Asserting
that the effect exists proves nothing — `transfer: true` cannot fire, because a
character does not own the class document. Assert on the ACTOR.

1. Apply a class that RESTRICTS. A Mage is the sharp case: `armourProficiency`
   `unarmored`, `weaponProf` `club,dagger,dart,staff`.
   *Observable:* `actor.effects` holds exactly ONE effect flagged
   `flags["acks-extras"].fromClass`; its changes carry the three keys.
2. Equip Plate Armor on that Mage and read the loadout.
   *Observable:* `getLoadout(actor).armorProficient === false` and the
   violations include `armorNotProficient`. A Fighter in the same plate is
   `true`. If BOTH are true the effect never reached the actor — which is the
   defect this step exists to catch.
3. Apply a second class over the first, then a third.
   *Observable:* still exactly one `fromClass` effect — a re-apply replaces
   rather than stacks, and a change of class removes the previous class's
   training rather than leaving a character trained by both.
4. Give a Fighter chain, a shield and a sword, all equipped, wait for the
   loadout to settle, then re-apply Fighter at the level held
   (`acksExtras.classes.applyClass(actor, cls, {level, confirm: false})`).
   Run it once with the saves and attack throw left as the class sets them,
   and once with them hand-edited first, so the apply writes real changes.
   *Observable:* no create, update or delete hook fires for any ActiveEffect
   on the actor. `system.ac.value` reads the same immediately and 2 s
   later. The training effect keeps its id.
5. On that Fighter, apply Thief (no Weapon & Shield), then Fighter again.
   *Observable:* each apply is ONE `updateActiveEffect` on the same training
   id, carrying the new class's `fromClass` stamp. After Thief there is
   exactly one `Equipment Loadout` effect, removed again after Fighter.

**Drive mechanics.** Observe with `createActiveEffect` /
`updateActiveEffect` / `deleteActiveEffect` hooks filtered to the fixture's
id, plus a `preCreateActiveEffect` hook on loadout-flagged effects. A create
with no local preCreate came from ANOTHER connection. Read
`/api/status` `users` with your own seat closed first: a GM seat open
elsewhere is a second loadout writer. It shares the one effect
(docs/equipment/TESTING.md, "Two windows of one GM"), unless its page loaded
before that fix: it then adds a second effect under a random id. Find classes
with `lib/library.mjs` `whenReady()` awaited first: `classItems()` answers
from what is loaded, and a cold shelf answers empty.

### Where the difference is VISIBLE (unfinished — read before shooting it)

The training layer's difference has no release snapshot, because nothing found
renders it on the character sheet. What was
established, so the next attempt starts here rather than repeating it:

- The violations are real and computed. A Mage in Plate Armor holding a Sword
  reports `weaponNotProficient`, `armorNotProficient`, `nonProficientUse`, each
  computed from the class's training.
- `proficiencyEnforcement` is `"on"` in the test world, so display is NOT gated
  behind a setting.
- The Worn & Wielded panel shows only the STYLE note
  (`ACKS-EQUIPMENT.wear.untrained`), and only when the active style is untrained.
  A Mage is trained two-handed, so a Mage with a sword shows nothing there — the
  panel is the wrong surface for this entry whatever the fixture.
- The armour and weapon notes are composed for the ATTACK ROLL
  (`equipment/roll-wrap.mjs`, "armour unusable by class"). That is the surface to
  shoot.
- `item.rollWeapon()` exists but posted no message when driven headlessly
  (`game.messages.size` stayed 0), which is consistent with it opening an attack
  dialog that nothing submitted. Driving that dialog is the unsolved step.

## Paths

Fixture: a disposable class with BOTH kinds of group — one authored, whose
options carry training, and one whose `source` is `"templates"` — plus two
template rows whose annotations name authored options. It must not be a stub
(give it a description and a level row) or `applyClass` refuses it and returns
`{applied: false}`, which reads as the feature failing when it is the fixture.

1. `acksExtras.classes.paths.pathGroups(cls.system)`.
   *Observable:* both groups; the `templates` one lists the ROWS
   ("Pit Fighter (<region>)"), and `cls.system.templates` is unchanged — the
   group points at the rows rather than absorbing them.
2. `applyClass(actor, cls, { paths: { region: "<one option's key>" } })`.
   *Observable:* the ledger flag carries `paths.region`, and the actor holds one
   `fromClass` effect whose changes are that option's training.
3. Re-apply choosing the OTHER option.
   *Observable:* the training SWAPS and the effect count stays 1 — a second
   choice replaces the first rather than stacking two regions on one character.
4. On a fresh character, apply the class with NO choice, then apply the template
   whose annotation names an option.
   *Observable:* before, no training at all (an unanswered group grants
   nothing); after, the group is answered and the training follows. Then apply a
   row printing no annotation: the earlier choice STANDS.
5. The class sheet's **Paths** tab.
   *Observable:* one block per group, options listed with their training, and
   the templates group marked as drawing its options from the rows.
6. **An imported class's variant group.** Needs the rulebook connected and
   the classes imported (Settings tab → Game Settings → ACKS II — Extras →
   Manage imports). Open the class sheet of `def.class.barbarian`, Paths tab.
   *Observable:* the variant group's **Group name** is the heading the page
   prints over its table's first column, not "Variant", and it holds one
   option per table row; a class whose variant table prints no heading keeps
   the label "Variant".

### A lang/en.json hazard: nested keys under a flat root

Adding the paths strings as a NESTED `"ACKS-CLASSES": { … }` object, in a file
where that root is written as flat dotted keys, made every
`ACKS-CLASSES.sheet.tab.*` label stop resolving — the class sheet rendered raw
key names — while `validate` passed, because every key it was asked about
existed. Flattening the new keys to match the root's existing shape fixed it.

**The mechanism is NOT established.** `ACKS-EQUIPMENT` and `ACKS-FORMATION` mix
both shapes today, including a nested `ACKS-EQUIPMENT.container` sitting over a
flat `ACKS-EQUIPMENT.container.expand`, and those resolve correctly — so the
obvious "nested shadows flat" rule is not it. A guard written on that theory was
drafted and REMOVED rather than shipped, because it fired on healthy data. Until
someone establishes what actually differs, the working rule is: **add keys in
whatever shape the root already uses**, and check one existing sibling key
resolves live afterwards.

## Classes whose register row withholds the name (rows 20 and 21)

Two RR classes, one barbarian power set, one proficiency and one class power
ship under neutral labels (`Class 20`, `Class 21`, `Tribal Origin 1–3`,
`Proficiency 15`, `Dark Fortress`); the words arrive at import from the
reader's book. No fixture is built: the subject is what an import makes, so the
walk reads the library's documents by cookbook id.

1. With RR and JJ attached, import the classes and the JJ tables
   (`Settings tab → Game Settings → ACKS II — Extras → Manage imports`).
   *Observable:* `def.class.class20` and `def.class.class21` exist and their
   names are the page's words, not `Class 20`/`Class 21`; the three
   `def.power.barbarianOrigin1–3` and `def.prof.proficiency15` likewise.
2. `acksExtras.classes.builder.raceItems()`.
   *Observable:* four race documents — `def.race.dwarf`, `elf`, `people1`,
   `people2` — each named from its ladder's value-0 label, each value-0 rung
   holding as many powers (refs or note names) as the page prints under it.
3. The class sheet of `def.class.class20` and `def.class.class21`.
   *Observable:* `system.race` is `def.race.people1` / `def.race.people2`,
   `system.builder.race.value` is 0 or more, and the proficiency list and
   templates name proficiency 15 by the page's words where the book lists it.
4. `acksExtras.classes.raceKeyOfClass(<class 20's name>)`.
   *Observable:* `"people1"`; a human class's name answers null.
5. Without JJ attached, run the same import.
   *Observable:* no race documents are made, and the class documents still
   import.
6. **Training read from a bounded paragraph.** With the classes imported and
   the rulebook connected, open the class sheet of `def.class.class21`,
   Overview tab. *Observable:* a training effect whose `add` changes are on
   `weaponProf`, `armourProficiency` and `styleProficient`, each holding what
   the page's paragraph grants (compare the three lists with the page; none is
   empty, and a style the paragraph denies is absent); the Training tooltip
   shows the page reference. A class whose spread has no such box (any other
   imported class) still carries the training its body text states.

## Teardown

Delete the character, the class item and the race item; for template
packages also the bundles, shared skins and specialized copies and the
RollTable (all carry `flags["acks-extras"].templatePart`; a shared part's has a
`key` and no class), and the fixture `Staff` weapon. Confirm no
`acks-extras.class` or `acks-extras.race` items named for the fixture remain
and the template folders are empty.

## The SYSTEM sheet's Notes tab: the prose shows whole

Fixture: a disposable character whose `system.details.biography` and
`system.details.notes` each hold eight paragraphs (about 2,600 characters),
opened on the system's sheet with the GM seat — construct it directly,
`new CONFIG.Actor.sheetClasses.character["acks.Ct"].cls({document: actor})`,
so the actor's own sheet choice is untouched. Render it at `height: 700` and
`changeTab("notes", "primary")`.

1. *Observable:* the window carries `acks-extras-classes-charsheet`; each
   displayed editor's `clientHeight` equals its `.editor-content`
   `scrollHeight` (the whole text, 561 px at base 14), each `.col-stretch` row's
   `clientHeight` equals its `scrollHeight`, and the tab is the scroller
   (`scrollHeight` above `clientHeight`). Without the fix both editors are
   150 px with the text scrolling inside, and the rows clip their feet.
2. Open the notes editor (its toggle). *Observable:* core's own box — the
   editor stays at its 150 px floor with the menu above the text, and the text
   scrolls inside it. Close it without saving.

Teardown: close the sheet and delete the character by id.

## Class modifiers (the SYSTEM sheet's Effects tab section)

The module's own character sheet edits training on its Stats tab — that
recipe is [character-sheet/TESTING.md](../character-sheet/TESTING.md),
*Training on Stats*. This section is the injected grid on the system's sheet;
switch the fixture to the system sheet first.

1. Apply a class to a character and open the **Effects** tab.
   *Observable:* a **Class modifiers** section above the effect list, naming the
   class, with three groups of pills; the training effect's own row is GONE from
   the list below it (one control, not two). A character with no class applied
   has no section at all. The Unarmed chip shows and does not answer the mouse.
2. Click a style pill, then a weapon pill on a class granting `all`.
   *Observable:* the style leaves `flags.acks-extras.styleProficient` and the
   remainder is rewritten in canonical spelling (`twoHanded,weaponShield`); the
   weapon grant is rewritten CANONICALLY — `all` becomes the size and category
   clauses that still hold plus the remaining weapons by name, the one clicked
   absent (`equipment/training-view.mjs`).
2b. Apply a class whose training is size- or missile-based — an imported class
   carrying `missile:all,melee:tiny,melee:small,melee:medium`.
   *Observable:* every weapon pill but Unarmed is lit — a chip lights when ANY
   of its class is granted, and the great axe (large) is not. Click Axes: a lit
   chip WITHDRAWS its class, so the grant is rewritten without the three axes;
   `missile:all` and `melee:tiny` stay whole, while the small and medium
   clauses, each now missing an axe, become their remaining weapons by name.
   Nothing widens: the module sheet's Stats tab lights exactly the same
   weapons. Click Axes again: the three axes return, and the grant is the
   canonical form of that set — which is NOT the printed four clauses, because
   the great axe was never in them; re-applying the class restores those.
3. Click an armour rung below the ceiling, then click the ceiling itself.
   *Observable:* the first sets `armourProficiency` to that rung; the second
   removes the change entirely. It is a ladder, never a hole in the middle.
4. Compare against the Inventory tab's Training row.
   *Observable:* they legitimately DIFFER — the section shows only what the class
   grants, the strip the effective profile (single and missile always available,
   an unset armour grant reading grey rather than as the permissive fallback).
   This is the design, not a bug; see DECISIONS 2026-08-25.
5. Disable the effect, then re-apply the class.
   *Observable:* the head marks it disabled; the re-apply restores the class's
   full grant over every toggle made — that is how edits here are undone.

## The 1st-level hit-die floor

**Fixtures.** A character actor you create, and one imported class with a
levels table. Nothing else.

**Steps.**
1. With no book imported, check `acksExtras.classes.firstLevelDieMinimum()` in
   the console. Expect 1 — the world has read no floor and applies none.
2. Generate the character through the Scores Generator on a low-Constitution
   score and note the hit points. This is the pre-import behaviour: no floor
   is applied.
3. Import the hit-point table (Reimport One Shelf → Rules tables, with the
   rulebook connected). `firstLevelDieMinimum()` now returns the printed floor.
4. Delete the character and generate a fresh one on the same scores.

**Observable.** The 1st-level total is now taken from a die read at the floor,
with Constitution added AFTER it. A d4 class can no longer roll below the floor
at all. The floor must NOT reach 2nd level: bind a 2nd-level character through
the picker and confirm the total is a full reroll of two dice, unfloored.

5. **A 1st level of two dice floors one of them** (the face arithmetic is
   `tools/test-classes.mjs`, "the floor raises the DIE, and Constitution lands
   after it"; typing the HD cell is step 2 of "A class with no maximum level"
   below). Fixtures, kept: a class
   item `classes/two-die-first-level` (a world copy of an imported class with
   its level-1 HD cell typed as `2d8` on the class sheet's Levels table) and a
   character `classes/hp-floor-character` with known Constitution; the walker
   builds both by hand, no walk does. Rig every
   die to fall 1 (`CONFIG.Dice.randomUniform = () => 0.975` on core 14; probe
   one roll first), then bind the class at 1st level through
   `acksExtras.classes.applyClass(actor, cls, {level: 1, confirm: false,
   rebuildVitals: true})`, the call the picker and chargen make. Restore
   `randomUniform` after.
   *Observable:* `system.hp.max` is the floor plus Constitution for the first
   die and one plus Constitution for the second, each at least one. Flooring
   both dice would read the floor plus Constitution twice.

**Teardown.** Delete both characters. The step 5 fixtures stay.

## The sheet's hit dice roll, and a refused chargen

**Fixtures.** Kept, built by hand in step 5 above: the class item
`classes/two-die-first-level` and the character `classes/hp-floor-character`.
Built and swept: a character
with no class, and for step 4 a class item whose ladders hold
`electedDamageBonus` with a character carrying one plain item.

**Steps.**
1. Shape the class's levels to `1d8` at 1st and `2d8` at 2nd, give the kept
   character Constitution 13 and bind the class at 2nd through
   `acksExtras.classes.applyClass(actor, cls, {level: 2, confirm: false,
   rebuildVitals: true})`. Rig every die to fall 1 (as in step 5 above).
2. Character sheet, Stats tab, the dice beside Hit Dice ("Roll the hit dice and
   write the result as the full total"), answer Yes. *Observable:* maximum and
   current are both the larger of 4 and the floor plus 2 (1st level's die at
   the floor plus Constitution, then 2nd's two dice at 1 plus Constitution each,
   held one over), never the 2 the bare formula throws; `flags.acks-extras.classes.hpAt`
   is that figure alone at level 2; the chat card reads "rolls new hit points"
   with the total and lists `1: 1d8 → …, 2: 2d8 → 4`. The card is the run's:
   delete it by its id.
3. The same on the classless character at 1st level with `system.hp.hd`
   `1d8` and Constitution 13. *Observable:* the floor plus 1, and no `hpAt`.
   Restore `randomUniform`.
4. **A refused chargen.** Call `acksExtras.classes.applyChargen(actor, cls,
   null, {wipe: true})` on the step 4 character and close the damage-bonus
   question it opens. *Observable:* it returns null and the character holds
   every item it held. Run it again and answer Missile: it runs through, the
   question asked once, the class bound and `damageBonus.applies` "missile".

**Teardown.** Sweep the classless character, the step 4 class and character,
and the cards. The kept fixtures stay.

## A skipped template die, and a package that answers the picks

**Fixtures.** A character actor you create, and one imported class that prints
starting packages (Venturer serves — eight bands, all bundled).

**Drive mechanics.** Core's generator template declares NO `value` attribute on
any input: the die and the scores are written into the DOM by its own roll
actions at runtime. So the page renders empty every time, and a scripted check
sets `input[name="scores.*"]` directly and dispatches `change`. Throw the
template die through core's own `button[data-action="rollTemplate"]` and allow
~3 s — it awaits a chat message. The generator applies at CLOSE, not at submit:
`requestSubmit()` then `close()`, and read the actor after both settle.

**Steps.**
1. Set the six scores, choose a class, and leave the template die UNTHROWN.
   *Observable:* `select[name="acks-template"]` renders with zero options, and
   the hint beside it asks for the die.
2. Submit and close.
   *Observable:* the die is rolled for the character and named in a notice with
   the package it reached; the class is bound, and the actor carries that
   package's proficiencies, gear and coin. Before this was fixed the same
   sequence left the actor with the scores and nothing else — no class, no
   items — which is the regression this step exists to catch.
3. Open the class picker on a fresh character and choose a class with NO
   package.
   *Observable:* the level-1 proficiency rungs are asked.
4. Choose a package on the same window.
   *Observable:* those rungs come OFF the page, and the Intellect bonus picks
   (raise the actor's `int` to 16 to make them appear) no longer list any
   ability the package's own "brings" line names. Apply, and each of those
   abilities is on the sheet exactly once.
5. Read any hint on either surface with `getComputedStyle`.
   *Observable:* `--acks-fs-body`, not `--acks-fs-fine`. The vendored
   `.acks-ui .form-group > .hint` matches at (0,3,0) and silently outranks a
   two-class module rule, so this is worth asserting numerically rather than
   by eye.

6. **A class that prints no packages at all** — the state a field report read as
   a broken menu. Create a class Item whose `system.templates` is empty (a
   hand-made class does this by construction) and select it on the chargen page.
   *Observable:* the menu is disabled, and the note under it says the class has
   no packages — NOT "roll the template die". Throw the die and tick the Judge
   override in turn: the note does not change and the menu does not open, which
   is correct. Both branches read the same empty array, so the override lifts
   the die-band filter and nothing else; a note that still asked for the die
   here is the defect this step exists to catch.
   *Then select a class that does print packages, without reopening the window:*
   the note and the menu recover. The page auto-selects the first class in book
   order, so a reader can land on the empty one without having chosen it.

7. **The override goes down and the write follows the page.** As GM: tick Judge
   Override, tick *build without a package*, then UNTICK Judge Override. First
   confirm the non-defect — re-tick the override and read
   `input[name="acks-manual"].checked`: it is `true` and the label is visibly
   there, so a dead menu at that moment is the tick saying so, not a fault.
   Then leave the override DOWN, roll the six attributes, pick a class, leave
   the template die unthrown, and save.
   *Observable:* the auto-roll notice fires and the package's proficiencies,
   gear and coin are on the actor. The page was offering packages, so the close
   must apply one. Before this was fixed the close read the tick that the page
   had stopped honouring, suppressed the rescue, and wrote a class with no
   package and no gold — the page showing one thing and the write doing another.
   Verify on the actor's own fields, not on the notification.

**Teardown.** Delete the characters you created, and the empty class from step
6; the imported class is content and is left alone.

## Hit points past the last hit die on a built class

Driven by `tools/live/classes-level-cap.mjs` (below, "A class with no maximum
level"), which covers the builder half; the racial half is by hand.

**Fixtures.** A class document in advanced (builder) mode, and the Dwarf race
document.

**Steps.**
1. With the class-builder tables imported, set a Fighting value that yields a
   fighter chassis and a maximum level past the last hit die. Press Derive.
2. Read the Hit Dice cells of the last die row and the row after it.
3. Set the class to a racial build spending the dwarf's value and Derive again.
4. Clear `Extra hit points per level past the last hit die` on the Dwarf race
   sheet and Derive once more.
5. On a class that already holds a casting grid, add a magic value whose type
   the imported tables cannot answer for (clear its fraction, or name a type
   the tables lack) and Derive; then Derive a class with no magic value.
   *Observable:* the first leaves the class's `system.casting` as it was and the
   report names the gap; the second writes an empty list.

**Observable.** The die count rises to the imported last die level and stops;
the next row carries a flat that grows by the per-level rate on each row
(cumulative, not per-level). The racial build's flat is larger by the race's own
rate; clearing that field shrinks it back. With the builder tables NOT imported,
the cells carry no flat at all; with the rates read but not the last die
level, no hit-dice cell is written — never an invented number. The derive
report shows no line for either gap (the plan's issues carry
`missingHpPastLastDie` and `missingLastDieLevel` as codes).

**Teardown.** Delete the class document; restore the race field if you changed
a race the importer materialized (a re-import will also restore it).

## A class with no maximum level

`tools/live/classes-level-cap.mjs`, run through the runner with the staged RR
and JJ books connected. Two seats (GM, Player).

**Fixtures** (markers, built by `api.fixture`): `classes/level-cap-open-class`
(a class with a levels table and no `maximumLevel`),
`classes/level-cap-capped-class` (the same with a cap and a citation),
`classes/level-cap-builder-class` (an empty class the builder derives onto),
`classes/level-cap-character` (a character the Player owns). Kept between runs.

**Steps and observables.**
1. Import the `Rules tables` pair for the 1st-level floor and the class builder
   (`cookbookImportTables(only)`). *Observable:* the GM and Player registries
   both hold the builder's last die level, its rates and the floor.
2. Open the class sheet on the open class. *Observable:* the Maximum level field
   is empty and reads "not set" with the class's page reference as its tooltip; typing a figure
   stores it and the tooltip says it was set on the sheet; clearing it stores
   `null`, never a stand-in; the capped class's tooltip names its citation.
   Typing `2d6` in the Levels table's HD cell at level 1 stores it on the
   level row.
3. Level the character through the Player's wizard on the open class, past the
   rows' last row. *Observable:* no refusal, no "at its maximum" claim; the
   per-level hit points record one roll each level; the picker's level field
   carries no `max` for the open class and a `max` for the capped one, and a
   level typed past it settles at it. The wizard reached directly on the capped
   class refuses at the cap and names it.
4. Run chargen from the picker on each class. *Observable:* a 1st-level
   character with one recorded roll and the floor recorded as imported.
5. Hide the floor table with an override layer carrying the run's tag (the
   layer is removed at the end by that tag alone) and repeat the climb. *Observable:* the step records no floor and the
   tooltip names none.
6. Derive the builder class with the tables, then with the last die level
   hidden the same way, then with it and the rates hidden. *Observable:* the dice rise to the
   imported level and the flat begins after it; absent level, no hit-dice cell
   is written and the Builder tab and the Derive dialog show no line for the
   gap; both absent, no cell and no line.
7. Set the builder class's racial value to -1 (no racial category) with four
   points spent on its categories and Derive. *Observable:* it takes the
   imported human maximum level (the Rules tables import reads it from the
   custom-class proficiency count) and a level row for each level to it; the
   Overview tab's Maximum level tooltip says it was derived on the Builder tab;
   the Builder tab's racial value input shows -1 with a floor of -1 and its hint. Set
   the racial value to 0 with the same four points and Derive again.
   *Observable:* it takes the racial table's row on its total, not the human
   figure, and no points-off report. Hide the human maximum level
   with an override layer and Derive. *Observable:* the Builder tab and the
   Derive dialog show no line for it, the summary reads "not set", and
   no cap and no level row is written (the plan carries `missingHumanMaxLevel`).
8. Open Settings tab → Game Settings → Imported Rules Tables → Open Ruledata
   Browser, press Edit on the builder's budget row, put a figure in
   `humanMaxLevel` and Save. *Observable:* the registry serves it and Derive
   gives the class that figure; Revert on the row restores the imported cap.
   The walk does nothing where an override of another's already stands on the
   row, and removes its own by Revert (and, failing that, `clearOverride`).
9. Read `acksExtras.classes.intBonusPicks` at every score. *Observable:* equals
   the system's modifier clamped at zero.

**Drive mechanics.** `cookbookImportTables` runs in a background job: poll
`globalThis.__lcImport`. A class whose `maximumLevel` is `null` must reach
`nextXp` as "no next rung", not `level >= null` (which coerces to 0 and reads
as capped). The walk compares imported classes against the imported last die
level only where the world holds imported classes; this test world holds none,
so that line is a note, not a check.

**Teardown.** Remove the run's override layers by their tag, then
`sweepTracked()` for what the run built; the four fixtures stay.

## A pick the character owes

**Fixtures.** A spellcasting class whose printed package offers a choice (the
Mage's spellbook template), imported with its templates.

**Steps.**
1. Generate a character on that template.
2. Read the chargen chat card.
3. Open the character's sheet and find the marker.
4. Click it and choose an option.
5. Re-run chargen on the SAME character (Reopen Chargen) and generate again.
6. Delete the marker by hand on a fresh character, then re-apply the class.

**Observable.** The card lists the pick under its own heading — not among the
things granted, and not among the unresolved. The sheet shows one marker,
readable as a question. Choosing replaces it with the chosen document and the
marker is gone. Re-running chargen does not produce a second marker beside the
redeemed pick. A world with no spell documents at all shows the marker and says
so when clicked, rather than offering an empty list silently.

**Teardown.** Delete the characters.

## A class surface built from an evicted library

**Fixtures.** One disposable `acks-extras.class` Item in the world sidebar (the
"homebrew class" the bug needs), and a disposable `character` actor.

**Drive mechanic — do not wait out the timer.** Foundry evicts a compendium's
documents 300 s after the last `pack.get`/`pack.set` (`lib/MODEL.md`). Waiting
for it live is unreliable on a shared world: any other session that opens an
Item sheet or reads a book re-arms the debounce for that pack, and the wait
silently measures nothing. The eviction has been observed firing; reproduce the
STATE it leaves instead, by the same method the debounce itself calls —

```js
game.packs.find((p) => p.metadata.label === "ACKS Cookbook — Item").clear();
```

`clear()` `super.delete`s the documents and leaves `pack.index` whole, so
`pack.size` drops to 0 while `pack.index.size` holds. Verify both numbers in the
same evaluation that clears, because the first library read afterwards starts a
background reload — that race is the bug, and it is narrow.

**Steps.**
1. Clear the pack and open the actor's Scores Generator in ONE page evaluation.
2. Read `select[name="acks-class"]`.
3. Tick **Judge override**.
4. Repeat from a non-GM seat (a separate browser profile — in-pane tabs share
   one Foundry session).
5. Bind the actor to a COMPENDIUM class (the picker, or write
   `flags["acks-extras"].classes.uuid`), then clear the pack and
   `await actor.sheet.render(true)` in one evaluation; open the level-up
   dialog on the same actor the same way.
6. A class held as TEXT alone: a second disposable character with
   `system.details.class` set to an imported class's name and no
   `classes.uuid` flag. Clear the Item pack AND one import pack of another
   type (an Actor pack), then `await actor.sheet.render(true)`, in one
   evaluation, timing the render.

**Observable.** The dropdown holds the **whole** class list, not the sidebar
fixture alone; the picks and template boxes describe a real class. Before the
fix it held exactly the sidebar classes, and ticking Judge override repopulated
it to 33 — the override is not a fix, it is any control that forces a re-render
after the background reload lands. On the player seat there is no Judge override
control in the form at all (`acks-judge` does not appear in the markup), which is
why a player who hits this can only escalate.

Step 5's render resolves and the sheet opens on the class's own figures; read
`pack.size` after it resolves and it is back to the index's count, because the
sheet awaits the reload the lookup started. Before the fix the render REJECTED
— `Cannot read properties of undefined (reading 'nextXp')` or `'casting'`,
depending on which reader met the index row first — and the window never
opened until a page reload; a player double-clicking a token saw nothing at all,
then a sheet minutes later once some other read had warmed the pack.

Step 6's sheet opens on the named class's figures, and every shelf that is not
an Item shelf — the Actor packs, JournalEntry, RollTable — still reads `size` 0
when the render resolves and seconds after: the text path no longer awaits the
library. The Item pack IS full afterwards, and that is expected: the registry's
own synchronous read starts the shelf reload, the one-class fetch queues behind
it, and the sheet's other reads need the shelf anyway. For the yardstick, time
`whenReady()` over the cleared shelves and `pack.getDocuments()` on the cleared
Item pack alone in the same session: the render lands near the second, far
below the first (on dev hardware, 7.0 s for the library, 2.7 s for the Item
shelf, 3.1 s for the render, 50 ms warm).

**Teardown.** Delete the class Item and the actors by the uuids the run
recorded.

## A choice left open, answered later

**Fixtures.** A disposable `acks-extras.class` Item built by hand with a choice
award at 1st level and another above it (3rd), each `choice.from:
"generalList"` — the one option source that needs no imported book content, and
the reason this fixture is BUILT rather than found: the shipped packs hold no
class with a choice award, because classes arrive by import. Plus a disposable
`character` actor, owned by both the GM and the provisioned player seat.

**Drive mechanics.** Tick **Show all classes** before looking for the fixture
in the picker. `offeredClasses` lists core classes plus whatever the actor is
already bound to, so a hand-built class is invisible until the box is ticked —
and `#classItem` answers an unlisted selection by falling back to the first
class offered, so the picker binds some cookbook class instead and says nothing.
Once the actor is bound to the fixture it stays listed either way; the trap is
only the first binding. (A class DROPPED on the sheet skips this — that path
sets the toggle itself.)

Rungs are addressed by the `<select>` names the two
surfaces mint: `choice-<index>` in the level-up wizard, `rung-<index>:<atLevel>`
in the picker. `awardKey` is that same positional `<index>:<atLevel>`, which is
what `awardsTaken` records — so the flag can be read against the ladder without
guessing.

**Steps.**
1. Bind the character to the class through the picker at 2nd, answering the
   opening rung.
2. Push XP past the threshold and press the level-up arrow. Set every choice to
   *leave open*, then apply.
3. Read `flags["acks-extras"].classes.awardsTaken` off the actor.
4. Level up once more, onto a level the ladder gives no award at all.
5. As the GM, open the picker (the graduation-cap button beside the class name)
   without changing class or level — and **read it without answering**, so the
   grant is left for the seat that has to prove it.
6. Join as the player who owns the character, open the picker from their own
   sheet, answer the open rung there, and read the actor back.

**Observable.** The *leave open* answer promises no schedule, and the wizard's
picks carry the hint naming the picker. After step 2 `awardsTaken` holds the
keys of the rungs that were closed and nothing for the open one. Step 4's wizard
offers no choice at all — the open rung is **not** re-asked, which is the
behaviour the label states. Step 5's picker lists it with its level
beside the label. Step 6 grants the ability, appends the key to `awardsTaken`,
and leaves the re-opened picker with no rungs — read off the ACTOR, not off the
dialog's return value. The button reaching that seat at all is the point: it
injects on ownership, not on GM.

**Two checks a natural fixture will not make for you.**

- *The hint's size.* It is inside `.acks-extras-classes-levelup-body` so the
  subsystem's hint rule can reach it; a bare `.hint` in a dialog body falls to
  the vendored 6pt micro-annotation step and is present, styled and nearly
  invisible. Compare its computed `font-size` against a hint inside
  `.acks-extras-classes-col` — `--acks-fs-fine` means the box was lost.
- *The scroll contract.* One rung and a hint do not overflow the window, so the
  contract is asserted and not exercised. Force it — cap `.window-content`'s
  height until `scrollHeight > clientHeight` — then confirm the footer is inside
  the scrolling region and scrolling to the bottom brings it back into frame.

**Teardown.** `api.sweepTracked()` — the class Item and both actors are the
run's own.

## An election an import left open

**Fixtures.** A world whose Judge-only library holds an imported character of
a class with an `electedDamageBonus` ladder (the Judges Journal's prepared
parties hold some). It is found by reading the library for a `jj.pc<n>` stamp
(`flags.acks-extras.cookbook.id`) whose class carries that ladder, and carries
no marker, being a compendium document. The walk's own fixture is a world copy
of it (`game.actors.importFromCompendium`), tracked at once. An election is
for good, so an answered copy cannot serve the next walk: the copy is built
each run and swept.

**Drive mechanics.** The stored bonus is `actor._source.system.damage.mod`,
and that object is live: copy it (`JSON.parse(JSON.stringify(…))`) at the
moment of the read, or a "before" taken by reference shows the value written
later. The prepared `actor.system.damage.mod` adds what effects give (a
fighting style), so an unelected character can show a figure there with zero
stored. The library's character is deleted with the driver's
`pageSweep([{ uuid, kind: "Actor" }])`, since `api.retire` looks a marker up.

**Steps.**
1. Setup is the subject: delete the library's character by its own uuid and
   press the importer's monsters step (`stepMonsters`), answering the step's
   own question. Record every dialog that opens.
2. Read the character back from the library.
3. Copy it into the world and call `applyClass(actor, classForActor(actor),
   { confirm: false })`, the picker's own call; close the dialog it opens.
4. Open the copy's sheet on the Class tab and hover the Damage Bonus row.
5. Choose a side in the row's select, and read the actor and the row back.

**Observable.** Step 1 opens the step's question and no other dialog, and the
notice counts the character as imported. Step 2: the class is bound at the
printed level, the flag has no `damageBonus`, and the stored melee and missile
bonus are both 0. Step 3: the Damage Bonus dialog opens offering melee and
missile; closing it resolves `{ applied: false }` and writes nothing. Step 4:
the row's select is empty and enabled, with an empty option before the two
sides; the tooltip core shows is the class's page reference, and neither the
row nor the select carries a `title`. Step 5: the flag holds `damageBonus`
`{ class, applies }`, the stored bonus on that side is the class's rung at the
character's level and the other side's is 0, `applied` carries the same figure
under `system.damage.mod.<side>`, and the re-rendered row shows the choice
and is disabled.

Not walked: the missile side, a player seat electing on a character it owns,
and reaching the select from the keyboard.

**Teardown.** `api.sweepTracked()` — the world copy. The library's character
is the import's own and is kept.

## Level-up safety: the one-level cap, a lowered level, a repeated rung

**Fixtures (Assistant GM seat is enough; every id recorded).** One disposable
`character`, bound at 1st through `applyClass(actor, cls, {level: 1, confirm:
false, rebuildVitals: true, grantAwards: true})` to a cookbook class whose
ladder prints one ability at two rungs — the Bard (an ability at 1st and again
at 3rd) is the quick case, since its second copy lands on the second climb.

**Drive mechanics.** The guard runs on the WRITING client, so the checks drive
real writes from the seat under test, never a mocked hook:

- *Core's award.* `actor.getExperience(n)` is the call both the party sheet and
  Deal XP make.
- *The sheet's fields.* Open the module sheet by class name —
  `Object.values(CONFIG.Actor.sheetClasses.character).find(e => e.cls?.name ===
  "AcksCharacterSheet").cls` (the first `acks-extras.` key is the follower card,
  not the character sheet) — set `tabGroups.primary = "class"` and render, then
  set the `system.details.xp.value` or `system.details.level` input and
  dispatch a bubbling `change`. The form submits EVERY field, so the write
  carries the unchanged level and hit points beside the one you edited; that is
  the shape the guard has to read correctly.
- *The wizard.* `openLevelUp(actor)` resolves when it closes: fire it, find the
  new DialogV2 holding `.acks-extras-classes-levelup-body`, set each
  `choice-<n>` select, click `button[data-action="ok"]`, then await it. Held
  options sit in the optgroup labelled *Already on the sheet*.

**Steps → observable.**
1. `getExperience` far past the class's 3rd-level threshold. *Experience reads
   one short of it, and a toast names the amount not recorded.*
2. Climb to 2nd, then type an experience past the 4th-level threshold into the
   sheet. *It stops one short of it; the Level up button shows (one level is
   owed), and after that climb the experience is under the next threshold, so
   the button is gone.*
3. The climb to 3rd lists the repeated ability under *Granted*. *The actor
   holds two copies.*
4. Type the level back to 2 on the sheet. *`hp.max` returns to what the climb
   to 3rd recorded for 2nd, current hit points capped beneath it; the 3rd-level
   rung key leaves `flags["acks-extras"].classes.awardsTaken`; `notifiedLevel`
   is null; abilities are untouched.*
5. Climb to 3rd again, answering the rung with the held option. *The rung is
   asked again with the held pick first; no item is created and the repeated
   ability stays at two copies; the hit-point floor reads from the restored
   maximum.*
6. Call `openLevelUp` twice in one breath, then raise the level by API before
   pressing the open wizard's button. *One dialog opens; pressing it applies
   nothing and warns that the level moved.*

**A typed level carries the class row.** Bind a second character at 1st the
same way. To read what the row should be, `await
import("/modules/acks-extras/scripts/classes/apply.mjs")` in page context; it
hands back the loaded module instance, so its `classUpdateData(actor, cls,
level, {election})` is the live builder. Compare every path it returns
(except level and class) with the actor, and with
`flags["acks-extras"].classes.applied`.
The core sheet is the `CONFIG.Actor.sheetClasses.character` entry whose key
starts `acks.`; its header holds the `system.details.level` input on every tab.

7. Type 4 into the module sheet's Level field. *Every row path matches 4th and
   is recorded in the applied ledger; `appliedLevel` is 4; hit points are
   untouched.*
8. Type 2 into core's header Level field. *Every path matches 2nd.*
9. `actor.update({"system.details.level": 3, "system.saves.death.value": 3})`.
   *The death save stays 3 and is left out of the ledger; every other path
   matches 3rd.*
10. `applyClass` at 5th, `confirm: false`. *Clean at 5th, `appliedLevel` 5:
    an apply's own write is left alone.*

**Chargen and a repeated 1st-level rung.** No imported class prints one
ability at two 1st-level rungs. Make one instead: `toObject()` a pack class
whose ladder repeats a ref, move its second rung of that ref to `atLevel: 1`,
and `api.create("Item", data)`. Then run `applyChargen(actor, cls, null,
{awardPicks: []})` on a fresh character. *`heldCount` for that ref reads 2,
and an `applyClass` with `grantAwards: true` after it leaves it at 2.*

**Not reached by this walk.** The legacy start's exemption (`uncappedXp()`)
needs a player with a fund; it is pinned offline in `tools/test-classes.mjs`.

**Teardown.** `api.sweepTracked()`. The wizard and chargen post chat cards
spoken by the fixture: `api.track` every `game.messages` entry whose
`speaker.actor` is one of the run's own actor ids before the sweep.

## A rung's pick takes its list's type; a failed climb stops by name

**Fixture `classes/levelup-player`.** A `character` owned by the Player seat
(ownership 3, default 0). Each run brings it to a known shape from the
Assistant GM seat first, after `primaryGMSettled()`: delete its embedded items,
unset `flags["acks-extras"].classes`, set level 1 and experience 0, then
`applyClass(actor, cls, {level: START, confirm: false, rebuildVitals: true,
grantAwards: true})` with the cookbook Fighter and experience set to
`cls.system.nextXp(START)`. Its own items and flag are the only state rebuilt.

**Drive mechanics.** The click is the Player seat's, on a second capture port:
open `AcksCharacterSheet` with `tabGroups.primary = "class"`, click
`[data-action="levelUp"]`, find the new dialog holding
`.acks-extras-classes-levelup-body`. An option's type is its definition's
`system.proficiencytype` (`fromUuid` on a `uuid:` ref, else `findByRef`).
Attach the error recorder and wrap `ui.notifications` before the click. To
make a grant fail, wrap the actor's `createEmbeddedDocuments` in the Player
page to throw once on an `ability` create, after the selects are set.

**Steps → observable.**
1. START 2, pick the first general-typed option of the 3rd-level rung (a
   class-list rung). *The added item is that proficiency with
   `proficiencytype` "class"; `awardsTaken` gains the rung key; hit points
   rise; no console error.*
2. START 4, pick any option of the 5th-level rung (a general-list rung).
   *The pick lands "general"; the fixed award lands "class".*
3. START 2 with the grant failure. *An error notification names the grants
   step; level reads 3; `hp.max` unchanged; `awardsTaken` empty; no item
   added. The console carries `level-up of … stopped at grants`.*

**Teardown.** The fixture is kept. Track the chat cards spoken by it, by id,
and `api.sweepTracked({only: [those uuids]})`.

## The wizard's kept roll

`tools/live/classes-hp-record.mjs` walks steps 1 to 4 (the Constitution effect
and not the changed score), 7, 9, 10, 11 and 12 of this section on the GM and Player seats; the walk builds or finds every fixture
named here and under step 12. Steps 5, 6 and 8 are pinned offline in
`tools/test-classes.mjs` ("the kept roll is cleared when the level moves, and
by nothing else"; "the stored maximum, not the prepared one, is what a
hit-point change starts from"; "the last die level is read off the class's own
rows, and a missing row follows it").

**Fixtures (kept; found by marker, built when none carries it).** Classes with
invented level rows, so no figure the walk prints is a book's:
`classes/hp-record-class` (a die more at each of four levels) and
`classes/hp-record-nohd-class` (no cell at all). The character
`classes/hp-record-character` is owned by the Player seat. Each step brings
it to a known shape from the GM seat first: its effects deleted,
`flags["acks-extras"].classes` unset, level 1 and experience 0, Constitution
set, then `applyClass(actor, cls, {level: START, confirm: false,
rebuildVitals: true})` and experience set to `cls.system.nextXp(START)`, which
is what puts *Level up* on the Class tab.

**Drive mechanics.** The click is the Player seat's: open `AcksCharacterSheet`
with `tabGroups.primary = "class"` and click `[data-action="levelUp"]`. The
wizard is the DialogV2 holding `.acks-extras-classes-levelup-body`; its hit
point line is the paragraph holding `→`, and closing the dialog without
answering is a cancel. A reload is a real `Page.reload` over the seat's CDP
target, never a navigation; mark the old page first and wait for a page
without the mark, since the old one answers *ready* until the reload takes it
down. The walk opens the wizard twice before the page reload it makes to attach
the boot recorder, and once after it.

**Steps → observable.**
1. START 2, open the wizard. *A roll is shown, and
   `flags["acks-extras"].classes.levelUpRoll` holds it stamped with level 3,
   mode `full`, the 3rd-level dice and the Constitution modifier.* (`full` is
   the only mode; a roll kept under any other is rolled again.)
2. Close it and open it again; then reload the Player page and open it again.
   *The same line and the same record each time.*
3. Raise Constitution to a score with another modifier and open it. *The
   record's faces are the same; the offer is those faces with the new
   modifier on each, none below one* (pinned offline in `tools/test-classes.mjs`,
   "a changed Constitution keeps the kept dice and recomputes only its own
   part, per die"). Put Constitution back, add an effect
   that ADDs to `system.scores.con.value`, and open it. *The same faces again;
   nothing is rolled.* Sweep the effect.
4. Open it and press Apply. *Level 3; the stored maximum is the figure the
   line offered; the record is gone.*
5. Give the character 4th's experience (the climb leaves it at 3rd's, where
   the wizard is not ready), open the wizard at 3rd and close it, then type
   the level back to 2. *A record for 4th is held, then gone.*
6. START 2 again with an effect that ADDs 5 to `system.hp.max`. *The line's
   old maximum is `_source.system.hp.max`, not the raised one; after Apply the
   stored maximum is the offered figure and the prepared one is 5 above it.*
7. Bind the diceless class at 1st with the maximum set to 6. *The maximum
   stays 6 and a warning says no hit points were rolled. The wizard shows no
   roll, offers one point more, carries the `levelup.noHd` hint, and keeps no
   record.*
8. Bind the gap class at 1st and open the wizard. *The record's dice are two
   of the size the class's last die row prints.*
9. Open Settings tab → Game Settings → the module's section. *No level-up
   hit point setting is listed: the wizard has only the rules' procedure.*
10. On the Player page, read `acksExtras.classes.intBonusPicks` over the
    scores 3–18 against `CONFIG.Actor.dataModels.character.getAttributeModifier`.
    *The system serves the function; the picks are its modifier clamped at
    zero, none at the lowest score, never falling; for a character, its own
    prepared modifier.*
11. START 3, set the stored maximum to a figure no roll of the class can make,
    then from the Player seat open the class picker
    (`acksExtras.classes.openClassPicker`), leave it on the class and level
    held, and press Apply. *The stored maximum is unchanged.* Open it again,
    type 4 into the level field (a `change` event, which re-renders the
    window), and press Apply. *Level 4; the maximum is rolled.*
12. The hit point record, read where a user reads it. START 2 (the bind
    rebuilds) and open the character sheet's Stats tab from the Player seat.
    *`flags["acks-extras"].classes.hpRolls` holds steps for levels 1 and 2,
    each with formula, faces, the Constitution modifier and the maximum; the
    1st-level step's `floor` is the imported figure, or null with the
    `hitPoints` table unregistered. The last step's `max` is
    `_source.system.hp.max`. The line under Hit points
    (`.acks-extras-classes-hp-record`) lists both levels' faces and maxima,
    and the `system.hp.max` input's `data-tooltip-text` names each level's
    formula, faces, Constitution part and the floor (left out where
    none was recorded), and RR ch. 1.* Hovering the input shows that text.
    Climb to 3 through the wizard. *A third step, its faces the wizard's kept
    roll's and its `max` the applied maximum; the earlier two unchanged.*
    Type a different maximum into the field. *The line and the tooltip give
    the stored and recorded figures side by side; no step is added.*
    Type the level back to 2. *The record holds levels 1 and 2 only.*
    Press the dice beside Hit dice. *The record is replaced, one step per
    level, its last `max` the new maximum.* Add an effect that ADDs to
    `system.hp.max`. *The tooltip ends with the figure in force.* Sweep it.
    A character whose classes flag is unset and whose maximum is typed.
    *The line reads "No hit point roll recorded"; the tooltip is the head and
    "No roll recorded", no step.* A class whose dice stop rising (a long one,
    twelve invented rows), bound one level short of a level past its last
    die level; climb with `CONFIG.Dice.randomUniform` rigged on the climbing
    seat (0.025 throws high, 0.975 low on core 14; probe one roll, restore it
    in a `finally`), once shaped low and climbed high, once the other way.
    *Both climbs record `kind: "roll"` with as many faces as the level's pool
    prints, `total` the faces with Constitution each plus the printed flat,
    and `max` the better of `total` and the previous plus one; the second
    names the previous maximum as `prior`.* Two characters with a
    Constitution modifier above zero, one bound to a class at 2nd level and
    one with no class whose formula is `2D6`; with every die rigged to 1 and
    the actor's `rollHP` watched, press the dice beside Hit dice on each from
    the GM seat. *Every step carries the modifier as `con` and a `total` of
    the dice with it applied; the classless one is one `whole` step of two
    faces; each card carries the record's Constitution part.* Set the
    classless one's formula to two dice terms and press the dice again.
    *A warning shows `rerollRefusal`'s reason, naming the formula in
    localized text; the hit points and record are unchanged; no card is
    posted; `rollHP` was never called.* Close the long class character's sheet and
    open it again on the Stats tab. *At the sheet's default width the line,
    its row and its column each have `scrollWidth <= clientWidth`.*

    The walk's further fixtures (kept, by marker): the class
    `classes/hp-record-long-class` (invented rows), and the Player-owned
    characters `classes/hp-record-high-character`,
    `classes/hp-record-blank-character`, `classes/hp-record-con-character`
    and `classes/hp-record-con-classless-character`. The watch on `rollHP` is
    an own property on each actor, deleted in teardown. The bind of step 12 goes through the
    real picker window (`pickerApply`); the hand edit is typed into the
    rendered Stats tab field; the reroll is the Stats tab's dice confirmed in
    its DialogV2. Core's tooltip manager is read through
    `game.tooltip.activate(input)`.

**Teardown.** The fixtures are kept. The cards the climbs post (made by the
Player's client, spoken by the fixture) and the effects of steps 3 and 12 are
tracked by id and swept with `api.sweepTracked({only})`.

## Experience follows a set level; tracking; leaving 0th level

**Before.** Import the `experience` tables with RR and JJ connected
(`acksExtras.importer.connectBookUrl(id, path, {remember: false})` for each,
then `cookbookImportTables(["experience"])`). The doc's tables must then hold
`zeroLevelXp` and `implicitSlots`. `acksExtras.importer` is assigned a moment
after `ready`; a script run at once finds it undefined.

**Fixtures (Assistant GM seat; every id recorded).** Three `character`s:
- an NPC: no `ownership` given, so no player owns it;
- a PC: `ownership: {default: 0, [playerId]: 3}`;
- a 0th-level character, player-owned: `system.details.level: 0`, Intellect
  10, a few hit points, and `items` copied from the cookbook pack with
  `toObject()` (drop `_id`). Take several general proficiencies, one class
  proficiency the class to be bound does not list, and the ability the
  class's 1st-level fixed award grants. Read each item's bucket with
  `abilityBucket` from `scripts/classes/sheet-tabs.mjs` before choosing.

Creating a 0th-level character logs six "You must provide an _id" rejections
from the acks system's `computeBHR`, which writes from `prepareDerivedData`.
They come from core and appear on any 0th-level create.

**Steps → observable.**
1. `applyClass(npc, cls, {level: 4, confirm: false})`, the sheet importer's
   bind. *Experience reads 4th's threshold.*
2. Type the NPC's level down on the module sheet's Class tab
   (`input[name="system.details.level"]`, bubbling `change`). *Experience
   reads one short of the next level's threshold, and the row follows.* An
   `update` that sets the level and an in-band figure together keeps the
   figure.
3. `npc.getExperience(n)` far past two thresholds. *Stored whole; no toast and
   no ready notice. `levelUpReady(npc)` is false.*
   `acksExtras.formation.xp.shareFor(npc)` gives `{share: 0, reason: "npc"}`;
   the PC's is a full share.
4. Bind the PC at 1st, then `getExperience` far past 3rd. *Capped one short
   of 3rd with the toast, and the ready notice for 2nd.*
5. On the 0th-level character, `getExperience` below the threshold, then past
   it. *`xp.next` reads the imported threshold for the proficiencies held. The
   ready notice comes once, on the second award, and `notifiedLevel` is 0.*
6. Open the module sheet's Class tab as GM. *The band reads "Advances to
   level 1" and the control reads "Choose class" (`data-action="levelUp"`).*
   Click it. *The class picker opens at 1st.* Answer each `rung-*` select (one
   `change` at a time: the window re-renders on each), then click its submit
   button. *Level 1; the maximum is the larger of the rebuilt one and one more
   than the old, and current hit points rise by the same amount; experience
   unchanged; Adventuring and the rung picks granted.*
7. The settle dialog opens (`select[name^="settle-"]`, each labelled by
   `aria-label`). *First answers: the fixed award's ability replaced, the
   unlisted class proficiency lost, the rest kept. The header counts the
   general proficiencies against the limit.* Mark some *erodes*, change a kept
   one to *replaced*, press `button[data-action="ok"]`. *The lost one and the
   Judge-replaced one are deleted, the award's own copy stays, the marked ones
   carry `flags["acks-extras"].erodes.since`, and a chat card lists all three
   kinds.*
8. Render both sheets. *An "Eroding" tag on each marked row: the module
   sheet's Abilities tab, and core's (`.acks-extras-classes-erodes`).*
9. A second 0th-level character, through `openClassPicker` and its submit;
   close the settle dialog instead (`close({animate: false})`). *Nothing is
   deleted or flagged, and only the picker's own grant card is posted.*

10. As GM, create a player-owned 0th-level character already past its
    threshold (a GM seat cannot test this: `levelUpReady` reads `isGM`). Log
    out, join as Player, and render both sheets. *The Class tab shows the
    band and its note but no `[data-action="levelUp"]`, core's sheet has no
    `.acks-extras-classes-levelup`, and `openLevelUp` toasts that the Judge
    chooses and opens no picker.* Rejoin as GM to sweep.

**Not reached by this walk.** A PDF character-sheet import, which reaches the
same `applyClass` call as step 1.

**Teardown.** Track the cards the picker and the settle post (spoken by the
fixtures), then sweep the run's own ids.

## A tradition's list and a level cap the spell pick; a kept spell relinks

Needs the seat's RR PDF connected, the spells imported and the classes
imported after them (the getting-started chain's order).

**Fixtures.** Through the driver's ledger: one disposable `character` bound
to an imported class whose page prints its own repertoire (a Casting row that
shows a spell-list count), and a second bound to a class the book gives a
whole tradition. For the relink, the unresolved-spell shape is built on purpose: a
disposable class (`api.create("Item", …)` from an imported class's
`toObject()` with a new name and no id) whose starting template's `spells`
row names an invented title nothing in the world answers; *Build packages*
on it writes the bundle and keeps that name printed on the row; then a
disposable `spell` Item of that title.

**Steps.**
1. Open the repertoire class. *Observable:* the Casting tab's tradition row
   shows the count line; `system.casting[0].spellList` holds that many entry
   ids, each resolving through `(await import("/modules/acks-extras/scripts/classes/registry.mjs")).findByRef(…)` to a spell.
2. Open the picker on the first character at 1st level and reach a spell
   rung (the template's "one spell of the character's choice", or a spell
   award). *Observable:* every option is on the class's list and of a level
   the slot grid grants at 1st; a spell of the tradition off the list is
   absent. On the second character the whole tradition is offered, still
   capped by level.
3. Bind the first character at a level the grid grants a second spell level
   at and reopen the rung. *Observable:* second-level spells of the list
   appear. Run the level-up wizard to a level the grid opens a new spell
   level at: its spell award offers that level.
4. Relink: on the disposable class, run *Build packages* again (or
   `acksExtras.importer.importTemplatePackages()`). *Observable:* the
   report's `relinked` names the bundle with its spell count; the bundle's
   `itemList` carries the spell; the row's `spells` no longer prints its
   name; the bundle's `flags.acks-extras.asImported.system.itemList` matches
   the live list, so a further pass reports nothing edited and nothing
   relinked. Apply the template to a fresh disposable character: the spell
   lands as a copy of the document.

### Drive mechanics (non-obvious, learned live)

- **A class the offer list hides falls back to another.**
  `openClassPicker(actor)` offers the world's offered classes and, when the
  actor's bound class is not among them (a disposable probe class, a homebrew
  one), opens on the FIRST offered class's rungs — the probe reads the wrong
  class and passes. Force it: `openClassPickerFor(actor, classItem)`, exported
  by `classes/assign-app.mjs` and not on the api.
- **A rung select carries a control option.** `select[name="rung-<index>:<atLevel>"]`
  lists `__answered__` ("already covered") before the spells; drop it before
  counting, and read each option's level off `findByRef(value).system.lvl`.
- **After a shelf repair, fetch the pack again.** `cookbookUpdateClasses`
  rewrites the class documents in place and `pack.contents` may be empty
  until `await pack.getDocuments()`; read the repaired `spellList` off the
  fetched document.
- **The pending-pick chooser renders late.** `openChoiceDialog(actor, item)`
  returns before its `DialogV2` exists, and the first one in a session took
  longer than a fixed three-second wait; poll `foundry.applications.instances`
  for the newest app whose element holds a `select` (it came within thirty
  seconds), then read the options off it — `__answered__` dropped, each
  level off `findByRef(value).system.lvl`. Set `size` on the select to lay
  the list open for a capture.
- **The level-up wizard is not awaited.** `openLevelUp(actor)` resolves when
  the wizard closes; kick it off, wait for its `DialogV2`, read
  `select[name="choice-0"]`, close it — the actor's level is untouched.

**Teardown.** `api.sweepTracked()`; quote it — the two characters, the
disposable class, its bundle and table (track their ids off the build report
and the class's `templateTable`), and the spell.

## A player's legacy (reserve fund, funerals, will)

**Fixtures (as GM, every id recorded):** the `experience` tables imported
(`acksExtras.importer.cookbookImportTables(["experience"])` with the RR
connected — check `acksExtras.classes.legacy.rates()` holds all three); two
disposable `character` actors, "Fallen" (experience set high, carrying gp
coin) and "Successor", both OWNER for the Player seat; a third, "Heir". The
ledger lives on the Player User: record its `legacy` flag before the run and
restore exactly that value at teardown — the User is a world seat, not a
fixture, so this one write is restored rather than swept.
`tools/live/classes-legacy.mjs` walks steps 2 (the reserve only), 4 and 6 to 9
from the two seats, with the fixtures it keeps under the markers
`classes/legacy-dead` (with a will naming the heir) and `classes/legacy-next`
(both owned by the Player), `classes/legacy-heir` and `classes/legacy-foreign`
(only observed, naming the Player as its player, holding coin).

1. Open Fallen's sheet, Class tab. *Observable:* a **Legacy** chip; the window
   names the Player seat as the player.
2. Record gp **Into the reserve** with "pay from the purse" on. *Observable:*
   Fallen's carried coin falls by exactly that gp; the ledger row shows gp and
   `floor(gp × reserveRate / 100)` XP; a card is whispered to the Judges and
   the Player; the chip on the open sheet shows the fund at once.
3. Record a **Heroic funeral**. *Observable:* "Unclaimed funerals" rises by its
   XP.
4. Open Successor's Legacy window, choose Fallen under **Following**, press
   **Start**. *Observable:* Successor's `system.details.xp.value` becomes the
   option's "grants" figure (fund + funerals, at most Fallen's XP); the funeral
   row reads "claimed by Successor"; the option now grants the fund alone,
   and lowering Fallen's experience below it caps the option there. A start
   that would not raise Successor is refused with a warning and posts no card.
5. On Fallen, name Heir with an estate and **Save will**, then **Settle
   estate**. *Observable:* a vault whose `vaultOf` is Heir's uuid holds the
   hint's net figure in coin stamped as Heir's (made by the settlement where
   Heir kept none: `api.track` it), Heir's own purse is unchanged, no row's
   `system.quantitybank` moved, and the card says "in their vault"; the will
   reads settled, and the window offers no settle control after it.
6. **As the Player seat** (a real join, who owns Fallen and Successor): the
   Legacy window from Fallen's Class tab draws the select (the Player alone), the
   Record reserve and Start sections and a delete button on each ledger row,
   and no Record funeral and no Settle estate. *Observables:* **Record reserve**
   with pay on lowers Fallen's coin by the gp, adds the entry to the Player's
   `legacy` flag and whispers the Judges and the Player; Successor's window
   **Start** raises its experience to the grant the ledger gives and adds a
   `starts` row; the delete button removes the entry from the flag; **Name the
   player** writes Fallen's `legacyPlayer`.
7. Still as the Player: `acksExtras.classes.legacy.record(fallen, {kind:
   "funeral", gp, pay: true})` returns null, raises the funeral notice, writes
   no entry and lowers no coin; `settleWill(fallen)`, over a will that names an
   heir (needs `experience.bankFee` imported), returns null and leaves the
   will as it was.
8. A character the Player only observes and that feeds the Player's ledger:
   the window shows the ledger's rows and no select, Record, Start, delete
   column, Save will or Settle; `record` on it writes nothing, pays nothing
   and raises no notice.
9. As the GM seat: the window draws the select (every non-GM user), both
   Record buttons, Start and Settle estate, and a funeral recorded through the
   API writes one entry. A second non-GM seat striking the Player's entry is
   refused (`tools/test-classes.mjs` covers it; the world has one Player seat).

**Teardown.** Delete the fixture actors and every card the run posted by the
ids read back as each resolved; set the Player User's `legacy` flag back to
the value recorded before the run (unset it if there was none).

## An ability's language grant is read off its own page

**Fixtures (markers `classes/language-grant-*`):** the Language proficiency
and the Bonus Languages power, imported from the connected RR and JJ (Items
sidebar → *Import Abilities*); a character with the Intellect modifier 0 and
no class tongues, so the only slots are the abilities'; the same two items
with `flags["acks-extras"].languageGrant` unset (a world imported before this
read, or `api.fixture` copies with the flag removed).

1. Import both abilities with the books connected. *Observable:* each item
   carries `flags["acks-extras"].languageGrant` as a whole number, and the
   ability sheet's Mechanics tab shows it in **Languages granted**; hovering
   the field names the page the item was imported from.
2. Give the character one copy of each and run `grantLanguages(character,
   class)` (page context, `scripts/classes/languages.mjs`). *Observable:* the
   open-slot carrier's capacity is the sum of the two figures, and a second
   copy of the same ability adds its figure again.
3. Unset the flag on a copy (a world or actor item). *Observable:* the
   Mechanics tab field is blank; re-granting adds no slots for that copy.
4. Type a figure into the blank field, then clear it. *Observable:* the flag
   holds the figure after the first save and is absent (not 0) after the
   second.
5. With a hand-set figure on an item, run Items sidebar → **Update
   Abilities**. *Observable:* the hand-set figure is unchanged; on an item
   whose flag is absent the update fills it from the page.
6. With the books not connected, create the ability by hand. *Observable:*
   the field is blank and the character gains no slots from it.

**Teardown:** `api.sweepTracked()` for the imported items and the character.

## The cold-shelf walk (template packages on a shelf that is not loaded)

A compendium keeps its index and drops its documents after an idle window
(docs/lib/MODEL.md), and `fromUuidSync` then answers with the index entry.
The repair pass has to run against that state.

**Fixtures (each id recorded):** a world `acks-extras.class` item C with a
`system.key` of its own; a `bundle` item B and a RollTable T created IN the
cookbook's Item and RollTable packs (`{pack}`), each flagged
`flags["acks-extras"].templatePart` with C's uuid and key (`kind: "bundle",
band: 3` and `kind: "table"`); then C's `system.templates` set to one row
naming B and `system.templateTable` to T.

1. `await pack.getIndex({fields: ["flags"]})` on both packs, then
   `pack.clear()` on both. *Observable:* `fromUuidSync(T.uuid)` is no
   Document, has no `results`, and carries the template flag.
2. `acksExtras.classes.templates.materializeTemplates(C, {create: false,
   folder: "x", tableFolder: "x", tablePack})` — the folder arguments keep
   the pass from making folders on a shared shelf.
   *Observable:* it resolves without throwing, and T holds one result naming
   B across the row's range.

**Teardown:** delete T, B and C by uuid; `pack.getDocuments()` on both packs
puts back what the eviction dropped.

## The builder's weapon-narrowing cost (unwalked)

The class sheet's Builder tab, Advanced mode, with the Judges Journal's builder
tables imported (Settings tab → Game Settings → ACKS II — Extras → Imported
Rules Tables, the `acks.classBuilder` document). Two seats are unnecessary; the
GM drives it.

**Fixtures** (marker `classes/builder-narrowing-class`, built by `api.fixture`):
an empty class in Advanced mode with a Hit Die value and a Fighting value, kept
between runs. Each step asserts the Fighting value and the ticked trade-offs at
its start; a kept fixture carries what the last walk left.

**Steps and observables.**
1. With the tables imported, set a Fighting value below the `xpDeltaMinFighting`
   the served `tradeoffs` table's weapon rows carry, and read the Accounting
   line's "XP for 2nd level". Tick one weapon trade-off. *Observable:* the line
   does not move.
2. Raise the Fighting value to the imported one and read the line again.
   *Observable:* the line rises by that row's `xpDelta`, which is the budget's
   `tradeInXp` times the row's `powersGained`; untick it and the line returns.
   Tick an armor, damage or style trade-off. *Observable:* no change at any
   Fighting value.
3. Put an override layer carrying the run's tag on the `tradeoffs` table whose
   weapon rows carry no `xpDeltaMinFighting` and a null `xpDelta` (the state an
   import leaves when the page's figures were not read; removed at the end by
   that tag alone), at the Fighting value of step 2 with a weapon trade-off
   ticked. *Observable:* at every Fighting value the line equals its total with
   the trade-off unticked.

**Teardown:** remove the layer by its tag; the fixture stays.

## A casting row's level cap

Needs the seat's BTA PDF connected and the By This Axe classes imported. A
scripted seat connects the staged copy with
`acksExtras.importer.connectBookUrl("bta", "acks-test-books/bta.pdf", { remember: false })`,
after waiting for `acksExtras.importer` to exist.

**Fixtures.** An imported gnostic class (the By This Axe class whose Casting
row has kind gnosis), found by its cookbook id in the cookbook Item pack, and
the kept `character` marked `classes/gnosis-walker`, bound through
`flags["acks-extras"].classes.uuid` and set to level 5 at the start of each
walk. A class imported before the cap had its own key holds the ladder in
`casterLevel` and no `levelCap`; its strip shows no gnosis line until the
Classes shelf is repaired (Settings tab → Game Settings → ACKS II — Extras →
Manage imports → Rebuild tab). Scripted, the repair is
`acksExtras.importer.cookbookUpdateClasses({ only, confirm: false, repair })`
with the two class ids; with the book closed it refuses both (`refused: 2`).
The repair can outlast a driver's evaluate timeout and the page can reload
under it, so read the rows again afterwards rather than trusting its return.

**Steps and observables.**
1. Open the class item (the cookbook pack → the class → Casting tab).
   *Observable:* the gnosis row's **Level cap** select holds the
   invocation-level ladder's key and **Caster-level ladder** is empty; the
   select carries its tooltip and aria-label.
2. Open the bound character's sheet on the Magic tab. *Observable:* the
   gnosis row's capacity line shows the text of the ladder's rung at the
   character's level, and `traditionCapAt` at that level answers the same
   rung's number.

**Teardown:** none; the character is a kept fixture and the classes stay.

## A typed class name is not a bound class

Walked by `tools/live/classes-typed-name.mjs` on the GM seat, with
`proficiencyEnforcement` set to on for the run and put back.

**Fixtures** (kept, found by marker): `classes/typed-name-typed`, a character,
and `classes/typed-name-applied`, a character holding an equipped weapon and an
equipped shield (armor type, `system.type` `shield`). The class is found at run
time among the library's non-stub classes, preferring one whose training effect
grants the weapon-and-shield style.

| Step | Do | Observable |
| --- | --- | --- |
| 1 | Type the class's name into the typed character's class field, no class applied; open the Class tab | The name resolves to a class document, yet `bound` is false; the tab draws the unbound line and no class link, bound line or next-experience note |
| 2 | Apply the same class to the other character through the picker; open the Class tab | `bound` is true; the tab draws the class link, the bound line and the next-experience note, and not the unbound line |
| 3 | On the applied character, read the loadout and the Equipment tab with the weapon and shield equipped | The weapon-and-shield style is active and reads trained (no untrained-style violation, no untrained tag); a failure prints the class key, the style tokens the class grants, the equipped items' types and the reading, and is the field report's finding |

The party sheet's member row has no untrained-style producer in
`scripts/formation` or `templates/formation`, so no step reads it.

## A class power worth several ranks

A By This Axe class power the page equates to several ranks of a proficiency
is several fixed rungs of one ref at one level (MODEL, "Award ladder"), and the
class grants one copy per rung. Walked on the GM seat with By This Axe
connected.

**Fixtures.**
- The By This Axe classes imported. A class imported before the rungs were
  split holds one rung per power, so rebuild it first: Settings tab → Game
  Settings → ACKS II — Extras → Manage imports → Tools tab → (Re)import
  individual entries, tick the class under Classes, with By This Axe open on
  the seat that picks. With the book closed the picker settles and writes
  nothing. A rebuild keeps the class's id.
- `classes/bta-award-ranks` (kept, found by marker): a character, built by
  `api.fixture` when nothing carries the marker.

**Steps.**
1. Read the class's `system.awards`. *Observable:* a fixed award's ref repeats
   at one level, once per rank, and every repeated rung carries its ref. A
   check that groups rungs without a ref counts the class's refless rungs as
   one repeated rung, and passes on a class imported before the split.
2. Clear the fixture's copies of that ref (items whose
   `flags["acks-extras"].grantedFrom` is the ref). Open its sheet, Class tab →
   Choose class, tick show all (a By This Axe class is not offered without
   it), pick the class, set the level to the rung's, and press Apply.
   *Observable:* the character holds one copy of the ref per rung.
3. Press Choose class and Apply again with the same class and level.
   *Observable:* the copies stand at one per rung; none is added.

**Drive mechanics.** The chip is `[data-action="classPick"]` on the Class
tab; the window's id is `acks-classes-assign-<actor id>`, its controls
`input[name="acks-showall"]`, `select[name="acks-class"]` (class uuids) and
`input[name="acks-level"]`, each set with a `change` event, which re-renders
the window; Apply is its footer's `button[type="submit"]`, and the window
closes once the class is applied.

**Teardown:** none; the character is a kept fixture and its copies stay.
