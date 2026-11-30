# Influence & reactions — decision record

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-09-02 — [the attempt ladder and the wage ladder are imported, not shipped](DECISIONS-through-v11.14.5.md#2026-09-02--the-attempt-ladder-and-the-wage-ladder-are-imported-not-shipped)

## 2026-11-27 — Influence keeps its own kind reader: the two readers answer different questions (T-0731)

Measured on a test world holding a full import, 1,982 actors in the world and
its packs (677 monsters, 49 characters): every kind `kindOf` gives beyond
lib's `creatureKinds` is one the actor's own name or class names. 152 monster
actors carry a kind by name alone, the organisation members and adventure
inhabitants the import leaves untyped, and each one's name names that kind;
2 characters take a demi-human race from a class whose race lib does not
read; 3 characters with no class read as human. No wrong answer was found.

lib's reader serves a scope filter, where an untyped creature stays
undetermined rather than guessed. Influence's serves the reaction roll, where
the race-relations row and the hatred notes need the kind the creature
plainly is. Folding influence onto lib was tried and taken back (ae89d9a0)
because it changed influence's answers.

**Rejected.** Merging the two readers. Giving lib the name matchers, which
would let a scope fire on a guess.

## 2026-11-28 — The dialog follows the current target (T-0378)

Ruled: the influence dialog uses the target the user has now, not the one it
was created for. While it is open it hears the seat's own `targetToken`
changes; a different actor takes the page, the modifier hook fires again for
that actor and its rows replace the previous target's, and a target cleared to
none keeps the one the dialog has. Reset defaults fires the hook for the target
it reads, and opening, following and Reset all go through one function
(`collectModifiers`), so the target on the page and the standing rows beside it
cannot come from two pairings. The caller's own rows are kept apart from the
listeners' so a change of target replaces only the latter. A dialog whose
caller named its target (a morale page opened from a creature's sheet, a
hiring page's candidate, a trade's location) stays on that actor: the name is
the caller's choice, and the user's targeting is not asked to override it.

**Rejected.** A dialog that keeps the target it was opened for, the
alternative the roadmap offered beside a Reset that re-fires the hook: it left
the page on a token the user had stopped targeting, with Reset the one way to
move it and the first target's rows still on it after.

**Not changed.** The system's attack dialog has the same complaint and stays
the system's: the owner declined a module workaround for it on 2026-11-03.

**Cost.** The hook fires on every change of target while the dialog is open,
so a listener doing heavy work runs more often than once per open; and a named
target's dialog is moved only by a drop on its party panel or by Reset.

## 2026-11-29 — The attempt ladder and the bribe's cost column have recipes

The `attemptTime` table had a reader and no producer (a `validate-producers`
waiver stood for it), and the bribe priced from the signing bonus ladders
alone. Both are now read from the Revised Rulebook's own pages by recipes in
`scripts/importer/books/rr/table-recipes-influence.mjs`.

- **Rung 0 is the initial reaction and costs no time.** The printed rows are
  the attempts, so rung n takes the nth row and the tracker's cap is the row
  count. `attemptTime` stores `{rows: [{time}]}` in the book's order; the time is
  the cell's own words, shown beside the rung and never interpreted.
- **A bribe tier reads `bribeCost` first, and the signing bonus ladder second.**
  This qualifies the 2026-11-05 entry in the archive, which priced off the
  signing bonus ladders because no recipe read the bribe's own grid. The book
  prints one ladder in three places, so a world imported before the new recipe
  existed prices as it did and moves to the bribe's page on its next import;
  the fee's tooltip cites whichever page answered. With neither read, the fee
  stays blank for the Judge to name, as before.

**Rejected.** Dropping the signing bonus fallback: it would have blanked every
bribe fee in a world until its next import, for a ladder that is already
imported and read from the hiring rules.
