# Close RR ch. 1 and Appendices B and C

The owner, 2026-12-08: "Next up, close chapter 1:" (§I.9 Homeland only a
language slot; §I.11 Age a plain number, no starting-age roll, no attribute
change by age, no death from old age; §I.12 Size and Weight not built), then
"Also close the apendecies. The rule for escaping Grabbed, Restrained, Webbed
or Wrestled is not built. Scars and permanent wounds are not tracked on the
character."

The architect's detail (procedure, imports, data, readers, page references)
is `aia-tmp/20261208-close-rr-ch1-architect-report.md` in `main`'s tree,
uncommitted. This plan overrides it where they differ.

## Shape

Four topics, three phases, each phase one clean session (Opus: it runs boards
and reviews agent work). Phase 1: `topic/character-vitals`, then
`topic/escape` (escape reads the character's size). Phase 2: `topic/aging`.
Phase 3: `topic/wounds`. Vitals and aging both touch `sheet.mjs` tags; escape
and wounds both touch `tabs/effects.mjs`; each pair runs in sequence.

All four boards are new surfaces and go to the owner. A phase makes its
boards first and sends them together, building its data slices meanwhile.
Each slice is one fresh `implementer` (scoped, design from its board). It is
landed with `acks-branch land` and walked on `main` by a scratch Playwright
spec on a free test node, then the spec is deleted. A slice marked *probe*
opens with a throwaway live probe of the seam named, and stops if it fails.
Every new table gets its VERIFY entry in `test-extraction-content.mjs`; every
landing writes its DECISIONS entry and a `changelog.d` fragment that says
where the feature is found. Rows are in build order.

| # | Topic | What | Board |
|---|---|---|---|
| V1 | character-vitals | `sizeBands` (RR 20) → `monsters/sizes.mjs`; `flags.acks-extras.vitals` {homeland:{culture,place}, size, stone, height, race}; `sizeKeyOf`, `statedBodyStone`, `homelandOf` read it | — |
| V2 | character-vitals | Edit Tags dialog and art-panel tags: culture select, place, size, weight (imported body as placeholder), height, race | D-V |
| V3 | character-vitals | official PDF: birthplace and size land on vitals | — |
| E1 | escape | RR 303 size step → `throws`; RR 507/514 → `conditions.escape`; `lib/escape.mjs` | — |
| E2 | escape | `equipment/escape.mjs`: slip and break per cause, result card, Effects/Rolls/monster-sheet presses; `CONDITION_SAVES` += grabbed, wrestled | D-E |
| E3 | escape | *probe: fixed-AC attack seam.* Cut and burn; restrained cut-free; webs at the count add Grabbed | D-E |
| A1 | aging | `ageAdjustments`, `agingRule` (RR 19); `lib/aging.mjs`; influence's `ageCategoryIndex` delegates | — |
| A2 | aging | starting age (RR 19) bound to `ClassData.startingAge` at import; class sheet is the hand path | — |
| A3 | aging | chargen's age roll, class-sheet field, age tag with category | D-A |
| A4 | aging | *probe: effect on `system.scores.*.value` and its clamp.* Managed age effect; PDF apply subtracts it | D-A |
| A5 | aging | old-age schedule, Death-save card, Judge's Mark dead | D-A |
| A6 | aging | birthday stamp and field; anniversary raise on world-time advance, with a watermark | D-A |
| W1 | wounds | `scarring` (RR 517) → lib `wounds` doc; standing math | — |
| W4 | wounds | `architect`: a vocabulary of wound mechanics; how each §C.1/§C.2 cell reads into it; the join to core's card | — |
| W5 | wounds | the cells imported into the lib `wounds` doc as structured rows; VERIFY entries | — |
| W2 | wounds | *probe: core's table registry.* Record press on core's wound card; Wounds section on the Effects tab | D-W |
| W6 | wounds | a recorded wound's effect carries its imported changes, statuses and tier, still editable by hand | D-W |
| W3 | wounds | *probe: reaction narrowed to intimidation.* Managed scarring effect: reaction and Disguise parts | D-W |

## Rulings for this plan (the orchestrator's, not the owner's)

- The aging floor is the class requirement and the printed absolute floor.
  No race minimum: §I.11 names none.
- Race for aging is `vitals.race` where set, else lib's registered reader,
  else human, as `ageCategoryIndex` already falls back.
- No repair check and no migration. The age effect appears on an age change
  seen after install, or from the age tag's own press on one character.
  Whether A4 owes an `upgrading` line is put to the owner at A4.
- Size adjusts the slip save only. The holder is the cause's origin, else the
  single target, else pending.
- A recorded wound is joined to the book's row by the card's table, d20 band
  and d6. The book's row supplies mechanics and tier; core's text stays the
  description. With nothing imported the wound records bare and its tier is
  picked by hand. Core's prose is never parsed.

## Owner rulings (2026-12-08, chosen from a question's options)

- Age clock: "Birthday raises age" (A6). A birthday is stamped at the
  starting-age roll and editable by hand; the lead Judge's client raises age
  on each anniversary. A character with no birthday does not age by the clock.
- Wounds: "Also import every cell" (W4–W6): every Mortal Wounds and Tampering
  cell's mechanics come from the Judge's copy, so a recorded wound applies
  itself.

## Not built: ROADMAP rows at landing

Homeland → language slot; the RR 303 step in maneuver saves (the shipped
Wrestle card); monster-import escape rows (holder part, cut-free damage);
wounds → henchman loyalty.
