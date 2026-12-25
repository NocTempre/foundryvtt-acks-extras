# Locations — not built

Re-issued 2026-11-14.

Work that is designed but absent, deliberately. Why it is shaped that way is [DECISIONS.md](DECISIONS.md).

## Pinning a place you are not standing in

The pin is the manual control over which places a character's sheet lists
([DECISIONS.md](DECISIONS.md), 2026-09-20), and it lives on the row — so a
place the sheet does not list cannot be pinned from the sheet. Visiting the
place once is the ordinary route, and the API
(`acksExtras.location.reach.setPinnedPlace`) is the Judge's. What is unbuilt is
a picker that offers the world's places to pin without standing in them; it
wants a search, because the world this rule exists for holds ninety of them.

## Trade routes that move a market's till

`tillTargetGp` (`system.market.tillTargetGp`, `scripts/location/data/location-data.mjs`)
is the till's stored float. Trade routes that raise and drain it are not built.
