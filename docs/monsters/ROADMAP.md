# Monsters — not built

Work that is designed but absent, deliberately. Why it is shaped that way is [DECISIONS.md](DECISIONS.md).

---

- **A leader part's `fixedHp` is not read.** The roll turns a leader part into an
  officer, not a stack, so the figure the recipe editor takes on a leader part is
  stored and never used.
- **Reset all has no undo.** The recipe editor's Reset all writes the import's
  copy at once and removes every part a Judge added; nothing keeps the recipe it
  replaced.
- **A count's block size, base, rounding and per-unit word have no control.** The
  recipe editor shows a count for every so many (`forEvery` with its `ratioOf`), a
  share's `ratioOf`, a printed `round` and a `perUnit`, and edits only the die,
  figure or percentage; a Judge cannot set or change the others by hand, and cannot
  turn a plain count into a for-every one. A control for them needs a design board
  first ("Design before build", `.claude/rules/ui-layout.md`).
- **The rules MM ch. 3 gives a monster's ability scores apart from a character's
  are not applied.** An entered score feeds the module's own throws through the
  system's table and
  Strength adjusts a monster's attacks; the
  chapter's other figures for a monster are not imported or read: Strength on
  maximum load, Dexterity on a non-humanoid's speeds, Constitution on each Hit
  Die roll, Charisma on its morale and its followers', and Intelligence on a
  sapient monster's proficiencies, languages and spell repertoire or a bestial
  one's tricks.
- **A monster sheet's attack figures do not include the Strength row.** The
  Attacks tab's throw and damage boxes are the system's own answer with no
  attack in flight, and the module's Strength rows join only an attack being
  rolled, so the dialog and the card show them and the sheet does not. Showing
  them on the sheet needs a seam question that answers with no attack, and a
  design board for the figure ("Design before build",
  `.claude/rules/ui-layout.md`).
- **A leader's mount and whether it speaks Common sit on its actor's flag and are shown nowhere.**
- **Monstrous Manual loadouts still not kits.** Read: the beastman breeds (pp. 48-53), the Man variants
  (pp. 217-231) and two single creatures (pp. 207, 244). Left, by page: a sentence holding two loadouts needs a reading
  that splits it at each anchor (pp. 116, 218, 224, 238); a loadout whose subject is a pronoun or a role, not its
  creature, has no name to be minted under (pp. 97, 116, 120, 159, 172, 220, 222, 227); a list that ends in a rule's effect, a parenthesis
  or a clause the list does not carry is not a list of items (pp. 102, 250), and pp. 74 and 316 open it with another
  verb. A single creature gets its kits only
  where it has a leader template, the one-variant template whose stamp is what its kit suits. The other pages that
  hold the clause (pp. 55-57, 267, 279, 318, 367, 392) use it for something that is not a loadout.
- **A lone monster's own recipe is not read at a Roll.** The Group generator stands a creature with no family and no
  leader template up as one group sized by its encounter line (`makeLone`); the recipe its sheet's Ecology tab edits
  (**Organisation…**) is a store no Roll reads, so the units, leaders and other parts it names are not made.
- **Escape figures from a holder's own entry.** A monster entry may print what escaping its grab or restraint costs:
  a penalty on the escape throw, or the damage that cuts a restrained creature free. The monster import reads
  neither, so an escape press takes the Judge's modifier and a figure typed at the press (RR p. 507). Read from the
  entry, each would be a part named with the entry's own page.
- **A creature's weapon grip has no control.** `heldGrip` answers the base die for every actor that is not a character, so a two-handed grip is neither offered on a monster's Inventory row nor rolled. Widening it changes what monsters roll.
- **A priced-at-nothing weapon dropped on a monster lists as its attack.** The Inventory tab reads a weapon of no cost on the monster chassis as the creature's body unless it carries the wielded-weapon mark, which its Add buttons stamp and a drop does not.
