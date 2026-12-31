# Vehicles — rulings

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-08-14 — [One sub-type, namespaced, rather than waiting for core](DECISIONS-through-v11.14.5.md#2026-08-14--one-sub-type-namespaced-rather-than-waiting-for-core)
- 2026-08-14 — [Land and sea are one sub-type, not two](DECISIONS-through-v11.14.5.md#2026-08-14--land-and-sea-are-one-sub-type-not-two)
- 2026-08-15 — [What a hull weighs is a fraction of what hit it](DECISIONS-through-v11.14.5.md#2026-08-15--what-a-hull-weighs-is-a-fraction-of-what-hit-it)
- 2026-08-15 — [Crew loss and hull damage do not stack](DECISIONS-through-v11.14.5.md#2026-08-15--crew-loss-and-hull-damage-do-not-stack)
- 2026-08-15 — [A vessel's day and a party's are kept apart](DECISIONS-through-v11.14.5.md#2026-08-15--a-vessels-day-and-a-partys-are-kept-apart)
- 2026-08-15 — [Buckets are derived per vehicle, never assumed per family](DECISIONS-through-v11.14.5.md#2026-08-15--buckets-are-derived-per-vehicle-never-assumed-per-family) — superseded in part by "2026-09-30 — One hold, and a vessel's passengers are in it" and by "2026-12-01 — The bucket calls and two getters leave the API (T-1102)"
- 2026-08-28 — [The team has two halves: abstract rows, real attachments](DECISIONS-through-v11.14.5.md#2026-08-28--the-team-has-two-halves-abstract-rows-real-attachments) — superseded in part by "2026-11-14 — 32. Four one-time conversions go, one slice per feature" (docs/DECISIONS.md)
- 2026-08-28 — [Stations: typed counts are the unnamed complement; named add](DECISIONS-through-v11.14.5.md#2026-08-28--stations-typed-counts-are-the-unnamed-complement-named-add)
- 2026-08-28 — [Station cells are chips, not follower cards](DECISIONS-through-v11.14.5.md#2026-08-28--station-cells-are-chips-not-follower-cards) — superseded in part by "2026-09-30 — An unproficient hand is weighed, and the badge says why without a number"
- 2026-08-28 — [The drop dialog asks; a seat drop does not](DECISIONS-through-v11.14.5.md#2026-08-28--the-drop-dialog-asks-a-seat-drop-does-not)
- 2026-08-28 — [Path B: the ground and the wind leave the code](DECISIONS-through-v11.14.5.md#2026-08-28--path-b-the-ground-and-the-wind-leave-the-code)
- 2026-08-28 — [Weights are true; the printed rate prices the unnamed head](DECISIONS-through-v11.14.5.md#2026-08-28--weights-are-true-the-printed-rate-prices-the-unnamed-head)
- 2026-08-28 — [crew.means is schema, not a phantom read](DECISIONS-through-v11.14.5.md#2026-08-28--crewmeans-is-schema-not-a-phantom-read)
- 2026-08-28 — [The sea's numbers come off the page too (Path B completes)](DECISIONS-through-v11.14.5.md#2026-08-28--the-seas-numbers-come-off-the-page-too-path-b-completes)
- 2026-08-28 — [Seamanship surfaces: derived trade, prefilled dialogs, a flag for the clock](DECISIONS-through-v11.14.5.md#2026-08-28--seamanship-surfaces-derived-trade-prefilled-dialogs-a-flag-for-the-clock)
- 2026-08-28 — [Draft equivalents import; mounts arrive flagged](DECISIONS-through-v11.14.5.md#2026-08-28--draft-equivalents-import-mounts-arrive-flagged)
- 2026-08-28 — [A mount's capacity has one store](DECISIONS-through-v11.14.5.md#2026-08-28--a-mounts-capacity-has-one-store) — superseded in part by "2026-08-28 — The animal's fields are a tab on this sheet, not an injected panel"
- 2026-09-30 — [One hold, and a vessel's passengers are in it](DECISIONS-through-v11.14.5.md#2026-09-30--one-hold-and-a-vessels-passengers-are-in-it) — superseded in part by "2026-12-01 — The bucket calls and two getters leave the API (T-1102)" (the keeping of `fillBuckets` and `poolsPassengersWithCargo` for the API)
- 2026-09-30 — [An unproficient hand is weighed, and the badge says why without a number](DECISIONS-through-v11.14.5.md#2026-09-30--an-unproficient-hand-is-weighed-and-the-badge-says-why-without-a-number)
- 2026-09-30 — [A vehicle deploys as a place by composition, and strikes by its own record](DECISIONS-through-v11.14.5.md#2026-09-30--a-vehicle-deploys-as-a-place-by-composition-and-strikes-by-its-own-record)
- 2026-09-30 — [Freight leaves a vehicle as a move, not a copy](DECISIONS-through-v11.14.5.md#2026-09-30--freight-leaves-a-vehicle-as-a-move-not-a-copy)
- 2026-09-30 — [The sheet is tabbed; hints say what the field does](DECISIONS-through-v11.14.5.md#2026-09-30--the-sheet-is-tabbed-hints-say-what-the-field-does)
- 2026-10-01 — [Coin crosses a hold by the rule every sheet keeps](DECISIONS-through-v11.14.5.md#2026-10-01--coin-crosses-a-hold-by-the-rule-every-sheet-keeps)
- 2026-10-01 — [Freight is refused on a sheet that lists no goods](DECISIONS-through-v11.14.5.md#2026-10-01--freight-is-refused-on-a-sheet-that-lists-no-goods)

## 2026-11-14 — The master mariner's rank is imported, and the Seafaring field's ceiling follows it

The rank that makes a master mariner was a literal in `seaSpeeds` (who may tack
in a strong wind) and in the hazard dialog's prefill, and its twin was the
`max` of the vessel's `seafaringRank` field, in the schema and in the sheet's
spinner. The importer now reads the rank from the crew page's sentence that
defines the role by its ranks (RR p. 315; the figure agrees with RR ch. 3's
Seafaring entry and RR p. 319) into `voyages.masterMariner`, and
`isMasterMariner` is the one test every reader uses. With nothing imported
nobody is a master mariner: the hazard dialog's box is unticked, `seaSpeeds`
answers `masterMariner: false` and `canTack` follows the wind alone, and the
field has no ceiling.

The session's call, owner may overrule: the schema's `max` is dropped and the
sheet's spinner takes the imported rank as its `max` while one is imported. A
data-model bound cannot read the registry, so the alternative was to keep a
figure in the schema; a field with no ceiling until an import is the blank
the rulings ask for. Rejected: reading the ranks a seat asks (`handProficiency`,
`seatQualification`) in the same change; they are separate printed figures on
the vehicles ROADMAP.

## 2026-11-29 — A crew's hunger slows a vessel and never a land vehicle

**Ruled** (owner, to "Carts: should a hungry crew slow them?"): "follow raw".
RR p. 321 reads a crew's hunger under oar or sail, and RR ch. 6, "Starvation"
and "Dehydration", and Appendix B change no pace. `landSpeed` reads no condition and the
Travel tab's crew switches show on a vessel alone. An example: a wagon whose
"Crew starving" was ticked makes the same speed as before it was ticked. The
stored switches stay on the record, unread for a land vehicle.

*Strongest counter (weak):* a Judge who ticked the switch on a cart to slow it
loses that; the effect layer still takes a speed change.

## 2026-12-01 — The bucket calls and two getters leave the API (T-1102)

The owner, on the uncalled-API row: "needs more investigation, might need finished not deleted". The investigation found no caller of `bucketsFor`, `fillBuckets`, `poolsPassengersWithCargo`, `crewCargoTrade`, or of the `VehicleData` getters `draftPull` and `canMove`, in any repo, branch or pack, and each answer already has a live reader.

**Ruled.** The six are deleted and `acksExtras.vehicles` is `apiVersion` 5 (root `docs/DECISIONS.md`, 2026-11-29 item 5: the version moves with the surface). The live answers: `holdFrom` and `holdOf` for the hold, `stationsFor` for who sits where, `draftPullOf` (attached animals included) and `landSpeed`'s `noTeam` and `seaSpeeds`' `shortCrew` reasons for whether a vehicle can move, and lowering a Stations count while reading the hold bar for the crew-for-cargo trade. Example: a macro that asked `fillBuckets(sys, occupants, stone).pooled.free` reads `holdOf(vehicle)` instead, and the number it gets also nulls when a body aboard has no known weight.

**Supersedes in part** the 2026-09-30 ruling "One hold, and a vessel's passengers are in it", which kept `fillBuckets` and `poolsPassengersWithCargo` "because it is published on the API", and the 2026-08-15 ruling "Buckets are derived per vehicle, never assumed per family" in so far as it named `bucketsFor`. New evidence: the owner's ruling above, no caller anywhere, and that the version bump now carries the removal. The getters had never been read, and `canMove` counted typed hands only, so it disagreed with named crew.

**Rejected.** Finishing `crewCargoTrade` as a published what-if (the owner's "finished"): it prices hands against the whole complement and ignores the shortfall the hold's capacity already counts, so it would be a second answer disagreeing with the bar. Keeping `fillBuckets` for its one-call convenience: two calls (`holdOf`, `stationsFor`) answer more.

**Cost.** An outside macro calling any of the six breaks at `apiVersion` 5. Staying: `berthStone`, `COMPLEMENT_MEANS`, `complementMeans`, `unnamedCrewGearStone` and `crewTradeCredit` stay; the hold and the stations read them.

## 2026-12-24 — A short crew sails full speed by day and less by night, or one pace for both

The owner: "The module must be brought into alignment with the book where it differs". Example: with "Day and night" picked, a ship short of some sailors shows a day's pace and a slower night's; "Day and night, at one pace" shows one figure for both.

**Built.** RR p. 322 gives a short crew two ways to sail. `sailShare` answers each watch from the one imported share of the sailors: the night's loss runs from a full crew to none at that share. The Travel tab's **Sailing** choice picks between them, and by day alone is what it starts on. It is a view choice, like the wind, and nothing refuses a night at sea to a vessel p. 318 would have anchor.

**Chosen in the building, not by the owner.** The page's first way is "Day and night" and its alternative is the third choice.

## 2026-12-24 — A piece of artillery is a vehicle of its own kind, with a sheet and a token

The owner chose "Make each engine its own creature" over a weapon item held by a ship, a person or a spot on the map. Example: a catapult is a token that is moved, attacked and served by its crew, and a ship carries it as cargo.

**Built.** `system.kind` `engine` on the vehicle sub-type (`engine.mjs`), each figure its own box over the imported one. Its shot is the system's attack throw by the crew member of lowest level, with an unsaved weapon (`equipment/engine-carrier.mjs`). An attack on any vehicle reads its Armor Class, and its card's Apply writes structural hit points.

**Chosen in the building, not by the owner.** A shot dice-scatters once for each started stretch of range; the thrower's own missile modifiers count on the throw and none on the damage. Not built: a vessel's arcs of fire, the harpoon's winch, petards, and burning after the first round, which the chat says and the Judge rolls.

## 2026-12-30 — An engine has a price

The price stands with the engine's other figures, its own box over the imported one, because the import now makes engines a Judge sells. Chosen in the building, not by the owner. No market sells a vehicle yet.

The Figures tab stands in two columns, the engine and its shot, so it fits its window with the added box.
