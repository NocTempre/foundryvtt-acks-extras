# IP doctrine: structure ships, content is imported (canonical)

Three rules, and the third is not a grudging exception to the first two:
**no rules WORDS ship, no page VALUES ship, and a REFERENCE to the page does.**
No `ruledata/` in any shipped artifact. The line is **structure vs content**,
and it is finer than it looks:

- **The procedure ships.** Which modifiers exist, when each applies, how they
  combine, what a failure costs, what order things resolve in. That a crowbar
  helps force a door and that its help is additive is the rule being
  performed, and it belongs in the function performing it.
- **The values do not.** A modifier's size, a botch band's edge, a rate, a
  price, a ladder rung — every number read off a page is content, however
  small and however alone. They arrive through the importer (acks-extras'
  `scripts/importer/`) from the GM's own copy and are **passed in**.
  `formation/jumping.mjs` is the pattern: it knows a proficiency raises the
  score and that the landing is a Paralysis save, and it takes `dexCap` and
  `saveBonus` as arguments because what Acrobatics is *worth* is printed, not
  structural.
- **A generic concept the rules are written in is not a value.** The owner:
  "If it is a generic concept that actual IP relies on to describe itself
  mechanically, it's likely it doesn't need imported." The rounds to a turn
  and the turns to an hour are the case it was said of. The book's procedures
  count in them, and they are constants in `lib/time-unit.mjs` with their page
  reference. "Likely" is the owner's word: a figure that is not plainly such a
  concept is put to the owner before its import or its constant is built, and
  so is an import whose blank case would stop basic play. The ruling is in
  `docs/lib/DECISIONS.md` (2026-11-25).
- **A table of options a reader picks from** — tiers, variants, qualities —
  is content whatever it is made of, and is registered rather than shipped.
  `lib/tables.mjs` has said "no book values, no fallback samples" since the
  extraction program; a frozen table in a `config.mjs` is that rule broken
  somewhere the gate was not looking.
- **The book's sentences never ship.** A user-visible string that states,
  explains or paraphrases a rule is its expression. A hint says what the FIELD
  does ("In feet."), never what the rule says ("A pit deals 1d6 per 10 feet
  fallen").
- **A printed proper NAME is content wherever it is written — an identifier
  included.** A person, a place, a body, a people: the words are the book's
  expression in a label, in a row's `name`, in an entry id, in an anchor a
  compiler matches on, in a test fixture, in a comment's example. The test is
  whether the word would do its job as a common one. A proficiency called
  Alchemy would — the module needs a name for the thing and that is what it is
  called — so it ships. A gate, a guild or a captain would not: nothing but
  that name makes it that one, which is exactly what makes the name the book's
  and not the module's. Such a row ships a NEUTRAL label (`POI 15`, `NPC 8`,
  `Organisation 4`), an id built from the same ordinal, and a LOCATOR — the key
  number the heading opens with, or a hash of the name's folded letters, which
  proves a page prints the name and cannot be read back into it. The words
  arrive at import from the Judge's own copy, like every other piece of
  content. Which row is whom is real knowledge and is kept: LOCAL-ONLY, on the
  rules shelf beside the extracts, never in the repo that needed it.
- **The page reference ships — everywhere, and deliberately.** A citation
  reproduces nothing. It is a pointer that only pays out to a reader who
  already holds the book, so unlike a copied sentence or a copied number it
  can never stand in for the purchase; it sends people toward the book rather
  than around it. It is also the module's audit trail: a Judge can check what
  the module applies against the page that says it, and a later session can
  tell a structural constant from a printed one by following the pointer.
  Cite in `lang/`, in a template, in a pack source, in a comment, in `docs/`.

## A printed value found in source is fixed by the work that finds it

A radius, a rate, a modifier size or a ladder rung already shipping in source
is not left on a ledger row for a later program. The work that finds it moves
it, in three parts: the importer reads the value from the Judge's own copy;
the world exposes it where a Judge can edit it (the registry's override
layer, or the feature's own form); and with nothing imported, the field
stays blank. No figure stands in its place: the page reference stands by it as
a link, the clue to where the figure is printed. Without the value the
feature only has to fail without breaking: nothing throws and no wrong figure
is written. A surface that cannot work at all without an import may say so in
one line, in the module's words, naming the book to import from, and nothing
more is built for that case. A larger missing-import surface built before
stays until work reaches it, and that work retires it to the line instead of
repairing it. The line never stands in for the hand path a Judge sets the
feature up by (`docs/DECISIONS.md`, 2026-11-28). Where the file is
another session's in-flight work, the finding goes to that session instead
of into its lines. The procedure is the `acks-printed-value` skill.

## What a citation does not do

**It does not launder the sentence beside it.** Strip the prose and the
numbers; keep the reference. Three shapes, one right:

| | |
| --- | --- |
| `"Search fee (RR 162)"` | **Right.** Names the field, points at the rule. |
| `"Search fee: 25gp per week (RR 162)"` | A printed value with a footnote. The number has to go. |
| `"Rolled weekly per hireling type searched"` | Unattributed derivative text — **the worst of the three.** |

The third shape is the one to watch for, because it is what "remove the
citation" produces when applied to a hint that was paraphrasing. Deleting the
pointer never deletes the paraphrase; it only hides where the paraphrase came
from. When a string is wrong, the fix is to rewrite what it *says* and leave
the reference standing.

Where a citation lived only in `lang/` and the string is genuinely being
rewritten away, the reference is **moved** into the comment beside the key's
consumer — not dropped. A pointer costs nothing to keep and is unrecoverable
once gone.

## Art: imported or attributed, never generated

The owner, 2026-11-18: "Find open art to attribute or better yet art/texture
imported from the book. Standing rule for repo no generated art." Every
picture, texture, ornament or glyph a surface draws comes from one of these,
in this order of preference:

1. **The Judge's own copy, through the importer**, like every other piece of
   content. The importer already cuts page regions to images (a scene's
   `crop`). A texture or ornament taken from the book ships as a register row
   that names the page and the box, never as the image. Any region of any
   picture may be boxed, a whole illustration included. The owner,
   2026-11-18: "You can use any part or whole of the images, they are not
   getting redistributed they are getting imported by the book owner".
2. **Openly licensed art, with its attribution intact.** Foundry core's
   `icons/svg` (CC BY, attributed by Foundry itself) and an optional module's
   files (such as `game-icons-net`) are referenced by path, never copied.
   Art published on the web is retrieved, not shipped. The owner, 2026-12-15:
   "I'd prefer to retrieve instead of ship". A register row names the file,
   the version, the artist and the licence; the Judge's import fetches it
   into the world; and each document that shows it carries a credit line
   linking the picture, the artist and the licence (`importer/commons.mjs`).
   A file copied into a repo ships a licence file beside it naming the
   author, the source, the licence and any change, per file.
3. **Never art the module makes**: no procedural texture (an SVG noise
   filter, a generated crack or grain), no AI image, no hand-drawn stand-in
   for a book's picture. Nor AI art someone else made. The owner, 2026-12-15:
   "no AI art content". A picture is checked for an AI mark (its page, its
   categories, its file's metadata) before a row names it. A design canvas
   marks a missing image as a labelled placeholder; a render made to show a
   look is a placeholder too and is never shipped.

The textures in `acks-design`'s `textures.css` predate this rule. They are
not extended, and a surface that needs a new texture takes it from 1 or 2.

## Enforcement

`ip-scan.mjs` hard-FAILS on a tracked `ruledata/` directory, on a LOCAL-ONLY
rules extract, and on a copyright notice inside machine data. That is the
whole of what a machine can decide.

**Neither the prose rule nor the value rule has a whole gate, and neither can.**
`npm run analyze` refuses typed dice, the register lint a typed menu. No regex tells a rule's sentence from an authored one, or a structural
constant from a printed one. A green `ip-scan` is evidence about paths and
paste artifacts and about nothing else — do not read it as a content verdict,
and do not let a release procedure read it as one either. Both rules need a
reviewer, every time. Book content reaches a world through the importer,
materialized from the GM's own books.

**The name rule can be audited, once a book has been aliased, and only then.**
A shelf that holds the pairing holds the search terms with it: the scanner
beside it reads the ring and looks for every name it knows in every TRACKED
file — whole, as a rare word of it, or as the row's id before the aliasing —
and reports row ids and paths, never the name, so its output is safe to quote.
It found two book headings serving as test fixtures in a file whose header
claimed every name in it was invented, and three people named as examples in
compiler comments; the register itself was clean. What it cannot do is find a
name in a book nobody has aliased yet — it knows only what the ring knows, so
a green scan is a statement about one book, never about the repository.

A label is held before that. The register lint (`labelProblems`) refuses a word
outside its list of plain words in the id, name, folder or title of a row that
stands for a place, a person, a body or a table. It reads no anchor and no
prose, and it asks only that a reviewer look: a word goes on the list when any
book could use it, and a name takes a neutral label.

The real gate fires **pre-commit** (`ip-quarantine.mjs`, armed by the
`prepare` script on every clone): a flagged staged file is unstaged and
appended to `.git/info/exclude`, so the commit proceeds without it and the
file cannot be re-staged by accident. Distinguish the two failure classes:
**a leak** (bulk book extracts, rules words, page values in anything tracked)
never ships and is purged from history if it landed; **app-licensed in-app
content** (what the importer materializes into a world from the GM's own
books) is legitimate and is not a leak when it appears in a screenshot or a
world backup.

This doctrine is deliberately stricter than the licence requires on words and
numbers — the margin is the point, and it is not relaxed because a particular
string looks legally safe. The margin buys nothing on attribution, which is
why it is not spent there. The ruling and its history are indexed in
`docs/DECISIONS.md`, "In force".
