# Partial stacks: show, spend, consolidate (plan, 2026-12-06)

The owner, 2026-12-06: "For items that have charges (bundles of arrows,
rations), need a way to show and interact with partial stacks. E.g. eat one
day of an iron ration (1 week) or used 6 bow attacks from the quiver. This
should include consolidating stacks as a non-combat action. Probably should
overlap with magic item charges code, although I'm not sure what stage of
development that's at currently."

Tree: `topic/partial-stacks` (`acks-branch open`), landed per slice and walked
on `main`. Design board (S0): https://claude.ai/artifact/HSt8TmgYsiCA7jdv7LpQfg,
waiting for the owner. S2 and S3 wait for its approval; S1 draws nothing.

## Ruling (session's, after an `architect` pass; the owner may overrule)

No new store. Four shipped stores answer one reader:

- Ammunition: `system.quantity` units with `gear.per` > 1 (importer ruling
  2026-10-22, in force); spent through `equipment/ammo.mjs` `consumeItem`.
- Food: quantity of units, `perUnit` from `formation/provisions.mjs`
  `provisionOf`, `flags.acks-extras.uses` days eaten off the top unit.
- Water: `provision.left` (vessels); quantity plus `left` (found water).
- Charges: core `system.charges {value, max}` on `item`, which
  `magic/research-outcome-live.mjs` already raises. Magic 4a's `magicItem`
  flag (weapons, armour) plugs in later as a fifth source. Consume swigs
  (`itemRun.activation.left`) keep their own box and never pool.

`lib/stack-fill.mjs` holds `registerFillSource({claims, read, spend, pool})`,
`fillOf(item)` and `spendFrom(item, n)`; equipment and formation register
their stores (lib imports neither, the `registerApparentDerivation` shape).
Fill = left / what the row's bundles hold (`per × ceil(qty/per)`, units ×
`perUnit`). Use… has no fight gate. Consolidate: twins are equal
`stackSignature(byOwner)` once quantity, `uses`, `provision.left`,
`containedIn`, `nocked` and the in-use marks are set aside; a row holding a
variation, effects or contents, a thrown-away row and another owner's row are
nobody's twin. The pressed row keeps its id; twins in its place pour into it;
a row in use is topped to a full bundle from twins anywhere on the actor; a
locked twin only where `lockBypass` allows. A token of the actor in a started
fight (`lib/actor-read.mjs` `fightOf`): a player is refused with a warning, a
Judge is warned and proceeds (docs/lib/DECISIONS.md, the "5A" rule). The
existing drop-join stays ungated.

## Slices

- **W0 (main, `live-tester`):** walk the core-quiver count fix: drag
  "Quiver, 20 Arrows" from the system compendium to a character (reads 20),
  fire once (19), wear it (the whole row goes to the place); a class kit
  granting a quiver reads 20; Divide 1 off a quiver and off core's
  "30 Sling Stones", and hand the last one to another character: each copy
  reads 1.
- **S1 (topic, `implementer`, nothing visible):** `scripts/lib/stack-fill.mjs`
  and its README row; lift `spendFoodFrom` out of
  `formation/provision-spend.mjs` `spendFood` (behaviour unchanged) and
  `drawWaterFrom` out of `spendWater`; a hand-eaten day calls `markFed` for
  the member's formation day, up to one day; registration in equipment and
  formation; a docs/lib/DECISIONS.md entry. A scratch check of the reader, the
  spend across unit edges and the pool, run, reported and deleted.
- **S2 (topic, `implementer`, after the board):**
  `character-sheet/tabs/equipment.mjs` (Use…, Consolidate, the fight state),
  `templates/character-sheet/gear-row.hbs`, `character-sheet/sheet.mjs`,
  `lib/stack-count.mjs` (the fill face and its provenance tooltip),
  `equipment/item-sheet/provision-fields.mjs` (Eaten, days), `lang/en.json`;
  a changelog fragment that says where each control is. Land, then walk on
  `main` with a Playwright scratch spec.
- **S3 (topic, `implementer`, only if the owner keeps the board's charges):**
  the charges source and the item sheet's Charges fieldset, hidden from a
  player until `magicKnowledge` says identified; delete the equipment
  ROADMAP row "An item's charges are shown nowhere".

`implementer` for every code slice: each is scoped and the design is ruled
here; nothing needs `architect`'s model.
