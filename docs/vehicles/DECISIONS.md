# Vehicles — rulings

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-08-14 — [One sub-type, namespaced, rather than waiting for core](DECISIONS-through-v11.14.5.md#2026-08-14--one-sub-type-namespaced-rather-than-waiting-for-core)
- 2026-08-14 — [Land and sea are one sub-type, not two](DECISIONS-through-v11.14.5.md#2026-08-14--land-and-sea-are-one-sub-type-not-two)
- 2026-08-15 — [What a hull weighs is a fraction of what hit it](DECISIONS-through-v11.14.5.md#2026-08-15--what-a-hull-weighs-is-a-fraction-of-what-hit-it)
- 2026-08-15 — [Crew loss and hull damage do not stack](DECISIONS-through-v11.14.5.md#2026-08-15--crew-loss-and-hull-damage-do-not-stack)
- 2026-08-15 — [A vessel's day and a party's are kept apart](DECISIONS-through-v11.14.5.md#2026-08-15--a-vessels-day-and-a-partys-are-kept-apart)
- 2026-08-15 — [Buckets are derived per vehicle, never assumed per family](DECISIONS-through-v11.14.5.md#2026-08-15--buckets-are-derived-per-vehicle-never-assumed-per-family) — superseded in part by "2026-09-30 — One hold, and a vessel's passengers are in it"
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
- 2026-09-30 — [One hold, and a vessel's passengers are in it](DECISIONS-through-v11.14.5.md#2026-09-30--one-hold-and-a-vessels-passengers-are-in-it)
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
