> **NOT IN EFFECT — proposal.** An architect's design for reading an imported adventure item's grants into effects (scope B of the 2026-10-28 item report). Nothing here is ruled; the rulings it would need are importer DECISIONS 2026-10-28 "An item a book introduces is worn where its page says" (*Rejected: reading the grants into effects now*) and the ROADMAP row "The items' grants". When a slice lands, its rulings move into DECISIONS, its text leaves this file, and the file is deleted when nothing is left. No MODEL text, test case or kept walk is written; the Tests and Walk lines below are what a slice is checked by in scratch.

# Item grants as effects: design

The ten items that `kind.adventureItem` imports get the slot, cost and magic mark today (`scripts/importer/adventure-item-binding.mjs`, `cookbook.mjs` `importAdventureItem`). What each one grants stays in its description.

Importer DECISIONS 2026-10-28 ("An item a book introduces is worn where its page says", under *Rejected: Reading the grants into effects now*) and importer ROADMAP ("The items' grants") name four missing pieces:
- attack and damage domains scoped to natural and thrown attacks;
- a wearer-level extraordinary mark;
- worn-gating of a plain item's transferred effects;
- a ruling on what a player character's claws are.

This design supplies all four. It reverses no ruling: that entry rejected the work because the machinery was missing, and this is the machinery.

The grant shapes are described by structure only:
- a flat bonus to attack and damage on one natural attack a turn;
- the same bonus on every natural attack;
- the same bonus on thrown attacks;
- extraordinary damage on those same attacks;
- a daily-limited surge;
- a daily spell;
- a flat bonus to AC and to every save;
- concealment against searching;
- consumables with timed effects.

## 0. Findings (grounded unless marked)

2. **A gate at read time re-evaluates on every wear change.** Embedded create, update and delete each call `parent?.reset()` (`client/data/client-backend.mjs`).
4. **Doc drift: equipment MODEL §3's "situational → surfaced as a toggle in the pre-roll dialog" does not exist.**
   - `collectEffectModifiers` marks a situational row and `sumModifiers` drops it.
   - `HOOKS.PRE_ROLL_ATTACK` (`equipment/constants.mjs`) is declared and never fired.
   - Core's attack dialog has only a free-text situational field.
   - The real per-attack seam is `makeAttackThrow({acksLib: {terms, damageTerms}})` (`lib/patches/attack-throw.mjs` `attackContext`).
5. `lib/vocab.mjs` `isNaturalMark` is the predicate (b) calls `isNaturalAttack`.
8. **No shipped document carries `"transfer": true` effects.** A grep found none in core's `src/packs/_source` or in extras' `packs/_source`. The only writers are the equipment item sheet's Add-effect action (`item-sheet/sheet.mjs` `#onAddEffect`, `transfer: true`) and the class training effect on class items.
9. **Every entry's description is already scanned for effects.** `executeEntry` scans any entry with a description into `fields.effects` (`effectScan`) unless the entry carries authored `effects.specs` (`executor.mjs`). Authored specs replace the scan and go through `materializeEffects`, which is all-or-nothing. So the ten item nodes already hold guessed effects, and the binding ignores them.
10. **`abilityModifiers` (`lib/effect-scan.mjs`) reads `flags.acks-extras.extras.effects` on every item an actor holds, of any type, with no worn test.**

## (a) Gating a worn plain item's transferred effects

Open: a magic slot over its capacity (`slotOverfilled`) does not suppress.

## (b) Natural- and thrown-scoped attack and damage

**Recommendation.**

Equipment's `EFFECT_DOMAINS` gains two numeric, roll-time domains, `attackNatural` and `damageNatural`. They are never folded into the loadout effect: core's `AttackTweaks` folds thrown into missile and has no natural split, and the loadout reaches characters only.

They are read by `equipmentContributor.attack`/`.damage` (`roll-wrap.mjs`) through `collectEffectModifiers`, which keeps each row's label, the item's name, as its provenance (ui-tooltips: "set by an effect: which").

Two rules for where the rows go and what counts:
- **The rows sit outside `weaponContext`**, which returns null for any non-character. An NPC wearing the item must get them.
- **Natural** is one lib predicate, `isNaturalAttack(item)`: a weapon whose `flags.acks-extras.naturalWeapon` is a `NATURAL_WEAPONS` key other than `weapon`. The importer already stamps that flag (`bindMonster`, `weaponPayload`), and the monsters sheet edits it. The predicate is built, `lib/item-model.mjs` `isNaturalAttack`; lib holds the vocabulary in `vocab.mjs` `NATURAL_WEAPONS`. Equipment MODEL §5 says monsters owns that enum, which is drift. `monster-sheet.mjs` switches to the predicate (finding 5).

Natural weapons skip the proficiency package: `weaponContext` returns null for `isNaturalAttack`.

**"One natural attack a turn"** is an election, not automation:
- The effect carries `flags.acks-extras.condition` (a lang key saying what the toggle does), so `sumModifiers` keeps it out of always-on sums. That is today's behaviour.
- The module's own attack surfaces (character sheet, monster sheet, Follower Card) offer "apply to this attack" and pass the row in `acksLib.terms`/`damageTerms`.
- On core's sheet the player has the dialog's free-text situational field.
- A checkbox injected into core's dialog (lib, also serving `slayer`) is ROADMAP, not this scope.

**Strongest counter (moderate):** nothing enforces once a turn. That is accepted: which attack takes the bonus is the player's choice, and counting it belongs to the table.

**Rejected:**
- *Folding into `system.attack.mod.melee`.* Swords would take the bonus.
- *An effect on each natural weapon.* Foundry Items apply no effects.
- *Writing `bonus.attack` onto the weapon.* That is a stored write, and it goes stale when the item is taken off.

## (e) A player character's claws: question for the user

The community book's class powers carry claws as prose; `register/cat` holds only icons. Until this is ruled, (b) and (c) reach NPC natural weapons and thrown attacks, but no player's natural attack.

**Question E: what is a player character's natural attack?** Answer "E1", "E2" or "E3", plus yes or no on E-sub.

- **E1: an embedded `weapon` the power grants, flagged `naturalWeapon`.**
  - For: core's sheets list it, and it matches monsters.
  - Against: it is `isPhysical`, so it shows in inventory, markets, storage and handover. It costs a hand (`loadout.mjs` counts equipped weapons). It must be exempted in each of those places, and re-made when the class is re-applied.
- **E2 (recommended): a roll-time weapon built from the power's typed `naturalAttack` row**, the way `rollUnarmed` builds the unarmed strike, and flagged so (b) and (c) apply.
  - The lib `effectField` already has `naturalWeapon`, `routine`, `roll` and `damage`.
  - For: the power is the one store, and nothing becomes goods.
  - Against: it appears only where this module draws a button, and a Judge tweaks it by editing the row.
  - Cost: the die is a page value, and `executor.mjs` `LOCATABLE_FIELDS` has no dice kind; `materializeRolls`' `formula` locator is the nearest thing. The class register rows gain a spec.
- **E3: the unarmed strike counts as the natural attack** for an actor holding such a power. Cheapest, but it takes the unarmed die and lethality.
- **E-sub:** does an ordinary unarmed strike count as a natural attack for these items at all?

## (f) What stays prose, and why

Each item below needs a use flow, a charge store or a reader that does not exist. A partial automation would read as complete and not be, which is why `materializeEffects` is all-or-nothing.

- **The daily-limited surge and the daily spell:** activation, frequency and charges are magic ROADMAP 4a; the timed effect and the cast are release 2.
- **Concealment against searching:** it changes another character's searching throw, and no seam lets a searcher's roll read the searched actor's gear. How much it hides is a page value.
- **Consumables:** one-use consumption is 4a; timed effects are release 2.

The binding writes no rows for these. The item's effects tab shows what it automates, and its prose holds the rest.

## (g) The importer side

**Recommendation: one binding, not a new kind.**

- The ten rows in `register/cat/p24-p26-items.json` gain authored `effects.specs`.
- `register/_kinds/adventureItem.json` declares the assist field and its note drops "until a magic-item binding". Unverified: which compiler stage copies specs for a composite kind.
- The specs ship structure plus short locators around the digit; the figures come from the Judge's own book at import.
  - Example row: `{type: "modifier", target: "attackThrow", attackScope: "natural", condition: "situational", from: {pattern}}`.
  - `tools/lint-register.mjs` caps literals at 60 characters and needs the new keys whitelisted.
- `executeEntry` already materializes authored specs.
- The binding reads `node.fields.effects` **only when** the cookbook entry carries `fields.effects.specs`. Otherwise it would apply the scan's guesses (finding 9).
- New vocabulary goes in lib:
  - `vocab.mjs` gains `ATTACK_SCOPES` (natural, thrown) and an `EFFECT_TYPES` kind `damageQuality`;
  - `fields.mjs` `effectField` gains `attackScope` and `quality`.
- Equipment translates rows into effect changes in a new `scripts/equipment/grant-changes.mjs` `grantChanges(rows)`, because equipment owns the effect contract. The importer already imports equipment modules (`cookbook.mjs`). The mapping:
  - attack and damage rows → the (b) domains and the thrown pair `attackThrown`/`damageThrown` (the rows' `attackScope` selects the domain; not mapped yet);
  - `damageQuality` → the wearer marks `extraordinaryNatural` and `extraordinaryThrown`;
  - `condition` → the effect flag.
- `importAdventureItem` writes one `transfer: true` effect, named for the item, with `flags.acks-extras.cookbook: {id}`.
- **Never store the rows in `extras.effects` on the item:** `abilityModifiers` would read them ungated (finding 10). The effect is the one store.

Not `kind.magicItem`: magic 4a reserves that kind for its `magicItem` power model, which is not built. When 4a lands, its binder reads these same rows into a power whose activation is a permanent bonus.

Judge tools: the item sheet's Add effect, plus a `docs/guides/equipment.md` section listing the keys. A row picker is ROADMAP.

## (h) Ownership

| Piece | Owner, file | Doc |
|---|---|---|
| Worn gate (the one `isSuppressed` wrap), the repair listing | lib, `patches/worn-effects.mjs`, `repair-checks.mjs` | lib MODEL/DECISIONS/TESTING |
| `ATTACK_SCOPES`, `effectField` keys | lib, `vocab.mjs`, `fields.mjs` | lib MODEL |
| Domains, contributor rows, `grantChanges`, the natural exemption | equipment, `constants.mjs`, `roll-wrap.mjs`, `attack-mods.mjs`, `silver.mjs`, `grant-changes.mjs` | equipment MODEL §3 (fix the drift), DECISIONS, TESTING |
| The binding and the register specs | importer, `adventure-item-binding.mjs`, `cookbook.mjs`, `register/cat` | importer DECISIONS, TESTING; close the ROADMAP row |
| Player natural attacks (after E) | equipment `actions.mjs` beside `rollUnarmed`; abilities owns the row | equipment and abilities MODEL |
| The `natural` predicate on the monster sheet | monsters, `monster-sheet.mjs` | — |

No core method gains a second owner.

## Order of work (each slice lands and is walked on its own)

5. **Natural domains plus the election.**
   - Walk: an imported natural attack on an NPC, a `weapon`-key attack, and the elected row.
   - Observables: rows on the natural attack only; the elected row appears only when chosen.
6. **Ruling E, then player natural attacks.**
7. **Importer binding.**
   - Tests: the new `tools/importer/test-adventure-item-binding.mjs` covers authored-only reading and the scan guard.
   - Walk: extend `tools/live/importer-typography.mjs` step 2.
   - Observables: each item carries one transferred effect whose numbers match its page, read by the walker; prose-only items carry none.

## Questions

Both ruled 2026-10-29 — DECISIONS, "A player character's natural attack is a
power's row": E2, the unarmed strike is not a natural attack, and a thrown
bonus follows the attack's kind. Section (e) is settled; the design is still
not in effect until its slices land.

## Unverified

- Which compiler stage carries specs for a composite kind.
