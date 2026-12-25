# Vehicles — not built

Re-issued 2026-11-14.

Rulings are [DECISIONS.md](DECISIONS.md).

- **The rest of a voyage** — river current bands and draft gates.
- **Automatons are not vehicles.** BtA ch. 6 is a crafting economy — the
  machinist's design / build / repair project system, with blueprints, a
  proficiency throw that eases with level, major/minor ability tiers,
  workshop values, fuel and maintenance — whose output is an ACTOR. Its binding
  targets are equipment (the crafting) and monsters (the construct). Only two
  register powers exist today (`def.power.personalAutomaton`,
  `def.power.designBuildAndRepairAutomatons`). An automaton that CARRIES — a
  howdah-backed colossus — does so through the same attachment layer as any
  monster; no vehicle work is needed for it.
- **The land vehicle table's crew/cargo pairs.** The sea tables import (the
  `voyages` document's extractions), the land vehicle table's pairs have no
  extraction, which is what would let a palanquin arrive with its non-linear
  berths already stated.

## Flight design space (nothing precludes it; nothing implements it)

No skyship system exists anywhere in the ACKS II corpus this family holds —
the one aerial-vessel hook is the **Flying Fortress** ritual (RR ch. 8
§VIII.8), which imbues a structure OR VESSEL with flight: its own speed
triple, an altitude floor and ceiling, an ascent rate, piloting from a seat
of power (strenuous stationary concentration above an HD threshold; several
pilots enable round-the-clock travel), drift when the seat is empty, and a
crash on dispel. When it is modelled, it is an EFFECT a vessel or structure
gains — a `flight {speed, altitudeFloor, altitudeCeiling, ascentRate}` block
plus a `pilot` STATION — not a third vehicle family; the stations surface
above seats a pilot with no new mechanism. Until then, one rule keeps the
door open: **no new two-way `kind === "sea"` branches** — a branch that
buckets "sea, else land" must be written so a third kind fails loudly rather
than silently landing in the wrong arm. The unit-scale
Air Combat layer stays out of scope with the rest of D@W (root
`docs/DECISIONS.md` §15). Sleds need no design space at all: a sled is a
homebrew land vehicle whose snow gates arrive with the terrain tables.
