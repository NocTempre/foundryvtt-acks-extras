# Factions — decisions

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force


- 2026-09-17 — [A relation is a stance and a note (2026-09-17)](DECISIONS-through-v11.14.5.md#a-relation-is-a-stance-and-a-note-2026-09-17)
- 2026-09-17 — [A ledger row can be about an organisation (2026-09-17)](DECISIONS-through-v11.14.5.md#a-ledger-row-can-be-about-an-organisation-2026-09-17)
- 2026-09-17 — [A faction holds places; the seat is one of them (2026-09-17)](DECISIONS-through-v11.14.5.md#a-faction-holds-places-the-seat-is-one-of-them-2026-09-17)
- 2026-09-16 — [Standing is a ledger of the Judge's values; RAW has no score (2026-09-16)](DECISIONS-through-v11.14.5.md#standing-is-a-ledger-of-the-judges-values-raw-has-no-score-2026-09-16)
- 2026-09-16 — [A faction is an Actor sub-type (2026-09-16)](DECISIONS-through-v11.14.5.md#a-faction-is-an-actor-sub-type-2026-09-16)
- 2026-09-16 — [The slander row stays with its holder (2026-09-16)](DECISIONS-through-v11.14.5.md#the-slander-row-stays-with-its-holder-2026-09-16)
- 2026-09-16 — [Kind matters once, and it is the Judge's (2026-09-16)](DECISIONS-through-v11.14.5.md#kind-matters-once-and-it-is-the-judges-2026-09-16)
- 2026-09-30 — [The unnamed people are a table, and it is the body's (2026-09-30)](DECISIONS-through-v11.14.5.md#the-unnamed-people-are-a-table-and-it-is-the-bodys-2026-09-30)
- 2026-09-30 — [The parent picker carries its own value (2026-09-30)](DECISIONS-through-v11.14.5.md#the-parent-picker-carries-its-own-value-2026-09-30)
- 2026-11-11 — [A concealed membership is withheld from a player's reaction dialog (2026-11-11)](DECISIONS-through-v11.14.5.md#a-concealed-membership-is-withheld-from-a-players-reaction-dialog-2026-11-11)

## 2026-11-29 — A seat Foundry grants OWNER on a faction curates it; the hidden marks stay the Judge's

**Ruled.** The owner: "follow foundry permissions, don't invent new ones", and "players get blocks, judges get warnings".
The sheet's holdings, relations, strength table and ledger, and the writers behind them (`acksExtras.factions`),
ask Foundry's ownership (`mayCurate`), not the Judge role. Only a Judge sets, clears or reads a hidden mark; a
granted owner's writes go by row against the stored list, so a hidden row is neither deleted nor revealed, and
the hide toggles answer a player with the sheet's `judgeOnly` warning.

**Example.** An owner changes a visible relation's stance and removes a visible holding; the stored hidden relation
and hidden holding come through the write as they were, and a new row the owner adds is never hidden.

**Rejected.** A new "faction curator" permission: Foundry's own grant already says who may write the faction.
