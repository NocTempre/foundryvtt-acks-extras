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

## 2026-11-29 — A result's printed words are imported and shown under its name (T-0512)

The owner on T-0512: "Name now, import text later". The names shipped first; a
roll's result card showed its name and its page reference and nothing else.
Eight recipes now read the words each result is printed with, from the Judge's
own copy, and the cards that name a result show them under the name. Example:
a Hireling Loyalty roll that lands on the lowest rung posts that rung's name
and page as before, and under it the paragraph RR 166 prints for it, when the
Revised Rulebook is imported.

- **One table per page, keyed by the consumer's result keys.** The tone pages
  store `{result1..result5: {text}}` (the result column's cell, read by
  `gridRows`), the modes `{<bandKey>: text}` (the page's paragraph for the
  result, read by the prose reader's new `passage` take). Tables are separate
  from the band tables (`diplomacyResultText`, `intimidationResultText`,
  `seductionResultText`, `intimidationNotes`, `hiringOfferText`,
  `hirelingLoyaltyText`, `hirelingObedienceText`, `irrefusableOfferText`), so a Judge's text override
  never carries the result edges with it, and each is declared with
  `expectTables` and edited in Settings tab → Game Settings → ACKS II — Extras
  → Imported Rules Tables like every imported table. `lib/tables.mjs`
  `resultText` reads either cell form.
- **A passage is bounded by the next result's anchor or by a count of
  sentences, and reads nothing when neither holds.** The run-in paragraphs
  share a paragraph and a column break, so an unbounded read would run into the
  next result or the page's furniture. The Loyalty page sets its table between
  the two halves of a paragraph; the recipe's `exclude` box keeps it out of the
  flow.
- **The intimidation notes are the sentence the page prints for each of the
  two results only it has.** Their lines on the card (`Result: Intimidated`,
  `Result: Overawed`) carry the sentence after the name and page.
- **The words sit where the card already names the result, and obey that
  card's audience.** On the tone card they sit under the reaction line, on the
  mode card inside the outcome callout, on the henchmen throw card under the
  hint, and on the departure card under its body. The public attitude-only card
  of a hidden roll and the sanitised reveal card carry none. No new secrecy
  rule.
- **Blank stays blank.** A result whose text was not read, or a world with
  nothing imported, shows the name and page alone, with no empty block.

**Rejected.** Adding the words to the existing band tables: the shared recipes
own those ids and a text override would carry the edges with it. Storing the
Intimidated and Overawed words in the reaction table's rows: the page prints
them as prose, apart from the table.

**The hiring offer's results (RR 162)** are the eighth. Their text shows on
the influence page's hiring card and the henchmen throw card, and under the
line a Try again answer posts to chat. Where a result key is shared by two
throws (Accept with élan), the throw card's hint cites the page of the throw
that rolled it, not one fixed page.

**Not built.** The head-count card a bulk offer posts names several results in
one line, and no placement for their words under it has been designed; it
stays name-only.

## 2026-12-24 — A reaction follows its pages: natural rolls, alignment, bribes and fear

RR 286-287, JJ 85-87. The readings are the building session's, not the owner's.

- **The limits on an unmodified 2 and 12 hold a further attempt's result too**, not the first reaction alone.
- **A failed bribe is a roll whose result is not toward friendly and leaves the target no better off.** Its further step applies on a first reaction as well. The step is the rule's own cost and is in code; the charge's unmodified roll stays imported.
- **Fear is a mark on the attitude item, not a second ladder.** A stored attitude from before it reads as not held by fear, since nothing says how it was won.
- **Ancient Pacts is offered, never ticked:** no field says a creature is intelligent.

## 2026-12-24 — A creature's Reaction button rolls on the Influence page

RR 286. The system's roll adds nothing for the party's face and holds no unmodified 2 or 12, so the button is answered as Morale is, by one shared wrapper (`lib/patches/page-roll.mjs`). A click rolls and a right click opens the page. The building session's readings: the face is a selected character, else the user's own, else the party's most charismatic; with no reaction table imported the system rolls, since it names a result and the page could not; one setting covers both buttons.

## 2026-12-24 — Fear and friendship go on past the roll

RR 286, JJ 86. The building session's readings: fear's condition is a press on a card and not applied by itself, because the page asks who began the fight and nothing records it; only an attitude won by a combatant of that fight counts. A creature hired off an unlinked token becomes an actor of its own, and its token is linked to it, since the roster can list no other.

## 2026-12-24 — An attempt's time is figures, and a press passes it

RR 286, 167, JJ 36, 310. This supersedes the 2026-11-29 reading that the time is never interpreted: the page prints a count and a unit, so the import keeps both and the card's button passes them. The building session's readings: the time passed is the page's first figure, not the calendar span in brackets; hours and days pass as elapsed time, with no wandering monster throws; a begrudged task's penalty is a press, since the result does not say whether a task or a journey was asked.

## 2026-12-24 — One set of rows says who thinks what of a character

The owner asked for abilities that bend a disposition, training under way and "favors/debts owed" beside the attitudes, and for troops' "morale "standing"", inspections included. The rest is the building session's.

- **Nothing new is scored.** `influence/regard.mjs` reads the ledgers, attitude items, training records and hired companies there already.
- **What lasts and what is in force are two steps of one scale.** The filled step is the lasting one. The outlined step is a bewitched attitude (RR 115) or a morale that an inspection raises for a time.
- **A favor is a line on the attitude item**, crossed off and not deleted when repaid.
- **A company's loyalty keeps a list of what moved it.** What came before the list is shown as one line.

**Not built.** A company has no loyalty throw of its own: no imported table answers it (RR 430).

## 2026-12-25 — A foe that surrendered or was captured is out of the fight

**Asked for by the owner**: "marking foes surrendered or captured". The two are conditions of the catalogue, so a token's status menu and the tracker's menu set the same thing.

- A marked foe counts as overcome (RR 310) and as incapacitated for its side's morale (RR 307), once: a prisoner who dies later is not counted again.
- **Chosen in the building, not by the owner.** The two forbid attacks and casting. One replaces the other from the tracker's menu. A captive's goods can be searched and its body not harvested.

**Not built.** A prisoner in the party's marching order.
