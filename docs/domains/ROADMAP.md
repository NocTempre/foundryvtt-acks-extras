# Domains — not built

Re-issued 2026-11-14.

Work that is designed but absent, deliberately. Why it is shaped that way is [DECISIONS.md](DECISIONS.md).

---

## Wave 3 — the automation

- **The title tier**, magistrates as actors, and tithes by congregation.
- **A month left half run**: the domain is written first, then each settlement;
  a settlement whose write fails is corrected by hand.
- **The cut-over**: the henchmen facts (domain income, social rank,
  stronghold) read the domain record first; today they read an actor flag or a
  marker item. The location's market class likewise reads its override, then
  its urban families, then the default, and `market.domainUuid` has no reader
  here.

## On the map

- **A map colour the Judge picks**: a field on the record, set in the
  frame, which the Domains mode reads before the hashed one.

## Not in any wave

- Call to arms: the troops themselves (their arrival is listed on the lord's Arrivals tab).
- Domain encounters: looting supplies alone, and a reaction modified by what an envoy says, are by hand. Garrison troops and
  their battle rating are typed.
- Ending the month on a calendar trigger, the growth of a congregation (JJ 99), and a budget of each character's activities
  (JJ 99-100).
- What a vagary asks a player to decide, and what it tells them, is the Judge's to play: who joins an alliance, which facts a spy gives away, what a friendly lord offers.
- A vagary's speed, supply, reconnaissance and weather are in force on the army's record and in the `troop-effects` contract; no march reads them yet.
- The party sheet naming its domain.
- Overseers of a construction project picked from the characters rather than counted (RR 174).
- A garrison troop roster (a record's troop table stays in the notes).
- Prune survival for an organisation's seat.
- Treasure for a ruler's entourage.
- A planned realm's borders on the map, its troops by kind (JJ 210), and its rulers' incomes beside their experience thresholds (JJ 199).
