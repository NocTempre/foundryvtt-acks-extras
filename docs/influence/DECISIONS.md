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
