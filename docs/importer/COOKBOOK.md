# Cookbook schema v1 — the shipped, engine-agnostic database

> Merged from the separate acks-importer repo on 2026-09-01. Text written before then names paths as they were there: `scripts/x.mjs` is now `scripts/importer/x.mjs`, `tools/x.mjs` is `tools/importer/x.mjs`, `flags["acks-importer"]` is `flags["acks-extras"]` (the importer's `generated` key is now `minted`), and `acksImporter.fn()` is `acksExtras.importer.<fn>()`.

Original design content (in-repo). The cookbook is the pipeline's **output
artifact**: a versioned database (plain JSON) that any engine binding can
consume. It contains **no engine vocabulary** (no Foundry types, no `system.*`
paths, no UI concepts), **no prose**, and **no values read from a page** — only
structure, pointers, and extraction assists. See `PIPELINE.md` for the
pipeline that produces it and `BINDING-FOUNDRY.md` for the first consumer.

Schema id: `"acks-cookbook/2"`. A binding declares which schema versions it
consumes; the instruction set below is **frozen per schema version** — old
cookbooks must keep executing forever. v2 (2026-07-24) is v1 plus the `grid`
instruction and the `kind.monsterTemplate` entry shape (a `template` wiring
block beside `fields`); nothing in v1 changed, so the executor accepts both.

## Files

- `cookbook/<book>.json` — the entries anchored in one book.
- `cookbook/registers.json` — shared lookup tables + definition/keyword nodes.

### `cookbook/<book>.json`

```jsonc
{
  "schema": "acks-cookbook/1",
  "book": { "id": "mm", "label": "ACKS II Monstrous Manual", "short": "MM",
            "pages": 441, "titleRe": "Monstrous Manual" },   // fingerprint
  "entries": {
    "mm.griffon": {
      "kind": "kind.monster",          // register kind id (opaque to the executor)
      "name": "Griffon",               // short label
      "cite": "MM p.171",
      "pages": [171],
      "fields": { "<fieldName>": <instruction>, … }
    }
  }
}
```

### `cookbook/registers.json`

```jsonc
{
  "schema": "acks-cookbook/1",
  "tables": {                          // exact-match lookup tables (assists)
    "damageGlyph": { "": { "key": "slashing", "ref": "def.dmg.slashing" }, … },
    "damageColor": { "#ff2e17": "extraordinary", "#2c2e35": "mundane" },
    "proficiency": { "Alertness": { "key": "alertness", "ref": "def.prof.alertness" }, … },
    "creatureType": { "Monstrosity": { "key": "monstrosity", "ref": "def.type.monstrosity" }, … },
    "subtype":     { "Bestial": { "key": "bestial" } }      // keyword: no ref
  },
  "nodes": {                           // definition/keyword/note nodes
    "def.type.monstrosity": {
      "role": "definition", "name": "Monstrosity",
      "aliases": [],
      "editions": { "acks2": { "book": "mm", "pages": [12],
                               "anchor": { "runin": "Monstrosity:" } } }
    },
    "def.prof.alertness": { "role": "definition", "name": "Alertness",
                            "editions": { "acks2": { "book": "rr", "pages": [] } } } // stub: page unfilled (verify warns)
  }
}
```

Lookup is **exact-match only** (every surface form the pipeline met is a table
row; aliases included). The executor never normalizes, fuzzy-matches, or
promotes. A token absent from its table renders as plain text.

## Addressing: geometry, not indexes

All content addressing uses **page geometry over the footer-filtered text
items** (`{x0,x1,y0,y1}` boxes in top-origin page points, the same space
`extract.mjs pageItems` emits). DTRPG watermarks each customer's copy with
different footer text, so raw item indexes differ per seat — geometry inside
the body region is identical across copies of a printing. The book fingerprint
(page count + title) gates edition mismatch before any instruction runs.

## Instruction set v1 (frozen)

An **instruction** is `{ "op": …, "page": n, … }`. The executor performs it
mechanically; every judgment already happened at compile time.

| op | inputs | output | semantics |
| --- | --- | --- | --- |
| `expect` | `box`, `text` | ok/mismatch | integrity check: the runs in `box` start with `text` (short label). Used for names/anchors; a mismatch marks the entry unresolvable this session (stub), never an error. |
| `text` | `paras: [ { box \| boxes, section?, dropText?, fixes?, continues? } … ]` | `[{section?, text}]` | assemble prose: for each para box, take items in reading order (y, then x), join, apply `fixes`/`dropText`. Paragraph boundaries AND section labels (`combat`, `ecology`, …) were computed offline from the book's own run-in headings; `@PdfText[id#section]` tags resolve section-scoped prose. A box that opens in lower case after one that closed without terminal punctuation is joined to it (a column or page turn); `continues` *(additive, 2026-09-17)* is the compiler saying the same of a box that opens with a capital, which the letter test cannot. A paragraph read through `boxes` *(additive, 2026-10-18)* takes the runs of every box as one paragraph: a sidebar set across the gutter shares the prose's lines, so the lines beside it are boxed one by one and its runs fall outside them all. |
| `value` | `box \| boxes`, `pattern`, `table?`, `split?` | typed value(s) | join the runs in `box`, apply `pattern` (below); if `split`, divide first and apply per segment; if `table`, map each token through `tables[table]` → `{text, key, ref?}` (miss ⇒ `{text}` only). `boxes` *(additive, 2026-10-18)* are read in the order listed, each in reading order, so a quick-stat block the column's foot cuts takes its run-on from the next column's top after its first part; every `boxes` reader shares that order. |
| `attacks` | `attacksBox`, `damageBox`, `glyphTable`, `colors?`, `colorTable?` | attack **modes** | parse Attacks + Damage live; both split on top-level `" or "` into aligned MODES (alternatives like "1 weapon OR 2 claws + bite"); within a mode, damage segments zip 1:1 with expanded attack names (stemmed to natural-weapon keys). Per segment: glyph → damage type via `glyphTable`; quality from the shipped per-segment **color annotation** (`colors[i]` over global segment order, e.g. `"#ff2e17"`) mapped through `colorTable`. Output: `{ text, throw, alternatives, modes:[{ count, throw, segments:[{name,naturalWeapon,damage,damageType,quality}] }] }`. |
| `art` | `select: {minW,minH,maxW,maxRatio}`, `name?` | image pointer | pick the page's illustration by the shipped criteria (or exact XObject `name`); the binding decides upload/usage. The image itself is seat-extracted. |
| `grid` *(v2)* | `box`, `label: {x0,x1}`, `cols: [{key,x0,x1,pattern?,table?}]`, `transpose?`, `rowTol?`, `minCells?` | `{rows: [{key,label,cells}]}` | a printed TABLE read by authored geometry — the MM's "characteristics by rank/age/tier" pages. Rows cluster by y; the label span names each row (key = `slugLabel`, shared with the binding); each column span parses through the cell-pattern library (`raw`/`int`/`num`/`dice`/`dashNull`/`intDash`/`rollBand`, plus `glyphs` mapping PUA damage-marks through a shipped table). `transpose` reads a sideways table (properties as rows, options as columns): one output row per COLUMN, cells keyed by slugged property labels. Header rows caught in the band parse almost no cells and are dropped but stay claimed. Values materialize from the seat's page, like every stat. |

| `heading` *(additive, 2026-09-17)* | `box` or `parts: [{box, page?, fixes?, glue?}]`, and one of `number`, `hash` | ok/mismatch, `found`, `title` | `expect` for a name the cookbook does not carry. The runs are joined WITH their fixes; a name the line broke is read in `parts`, a part marked `glue` continuing the word the part before it broke. A `number` is checked (the heading's first token folds to exactly this key number, so `36.` never passes on `36U.`): on a mismatch `title` is null and the entry stubs exactly as under `expect`. A `hash` (`printKey` of the joined text, `scripts/importer/printed-name.mjs`) is not compared at import: the words under the box are read as they stand, a blank box leaving the binding on its neutral label. The hash identifies the entry to the code that matches names by it, and the compiler and `verify-cookbook.mjs` prove it against the reference copy. `title` carries the words as printed for the binding to name the document with. Nothing v1–v2 changed: an entry that ships its label still uses `expect`. |
| `ocr` *(additive, 2026-11-13)* | `page`, `then`, `unread?` | what `then` returns | text printed inside a picture, which has no text layer: the page's corrected OCR lines (`pictures`, below) become text runs in the picture's source samples, and `then` — a `heading`, `text`, `value` or `grid` with no `page` of its own, never `expect` — runs over them through the executor's own ops, boxes read in those samples. `unread`, on a `value` only, lists dotted paths into the parse that are deleted after it runs; each is a miss `{field, unread}` with no `error`, echoed as `result.unread`, for a surface to say "not imported". A page with no extraction is a miss of the field. |

**A printed proper name is read, never shipped.** An adventure's own names are
its expression, so an entry compiled from such a row carries a neutral `name`
(`POI 30`, `Organisation 4`) and a `heading` instruction, and the binding names
the document from `fields.name.title`. The locator is a pointer of the same
standing as a page number: the key number the book prints, or a hash of the
name's folded letters that says nothing about what they are. A class's or a
definition's display heading takes the hash too.

**Defenses are materialized, never baked.** Immunities / resistances /
susceptibilities are not shipped per creature. The executor scans each
monster's OWN extracted description prose (from the seat's book) against a
shipped vocabulary — the damage-type keys plus the `defenseEffect` register —
and emits `fields.defenses`. The cookbook embeds only the enum vocabulary and
the fixed verb patterns; *which* defenses apply comes from the seat's copy, and
a bookless seat gets none (the GM who owns the book imports them into world
data). This keeps the rule: point at where the keyword lives, don't reproduce
which apply.

**Observations over runtime derivation.** When the compiler can observe a
presentation attribute (ink color, emphasis, position), the cookbook ships the
*observation* — "this glyph prints red" — never machinery for the runtime to
re-derive it. The runtime performs no operator-list walks and no visual
scraping; it maps shipped observations through shipped tables, gated on the
seat's book yielding the content they annotate. Observations are plain data, so
a chef can hand-author one wherever automatic attribution fails.

**Patterns** (fixed library, part of the frozen set): `raw` (joined, trimmed),
`int` (first integer), `throw` (the first `n+` target, as an integer — `int`
on a line that opens with a die expression returns the die count), `countWord`
(a count said in words, "once"/"twice"/"three times", as an integer), `perUnit`
(additive, 2026-11-29: an interval said as a unit with no count before it, one
turn, as 1, else 0; the compiler picks it for a zone's `everyAt` box that holds
one), `factor` (additive, 2026-11-30: a multiplier printed as a fraction, a
fraction glyph or a figure after a times sign, found anywhere in the box; read
for a zone's `travelAt` box), `dice`
(first `NdM±k`), `refList` (split on `,`,
tokens trimmed), `spoilList` (component regex → `{name, weight6, cost,
effects[]}`), `statValue` (short run up to the next label), `statline`
(additive, 2026-07-22: the AX-line inline quick-stat block — top-level `;`
segments classified by leading token into class / ability scores /
Proficiencies / Equipment / Class Abilities / Spells, the core clause read by
keyword — `MV, AC, HD, hp, #AT (weapon n+), Dmg, Save/SV, ML, AL, XP` —
tolerating the era's missing commas; unrecognized segments degrade to
`extra[]`, absent keys are absent, never a throw. Additive, 2026-10-17: a bare
`D` opening a clause is damage where no `Dmg` is printed, and `hp` reads a
list of figures, one per creature, as `hpList`, with `each` as `hpEach` and a
trailing parenthetical as `hpNote`. Additive, 2026-10-18: a `Repertoire:`
segment reads as `repertoire`, joined by every segment after it that opens
with an ordinal, since a semicolon closes each spell level), `countParen` (additive, 2026-10-17: the
count a quick-stat label prints in its last parentheses — a whole number as
an integer, other text holding a digit as printed, else null).

**Value configs** (shipped per instruction, mechanical): `stripRoll` (drop a
trailing "N+" roll target before lookup), `stripColon` (drop a trailing ":"),
`stripParen` (drop one trailing parenthetical) — AX quick-stat labels print
"Skeletons (12):", creature-table keys are clean names.

**Fixes** (text-assembly transformations; never corrected text, with one
exception: a picture's OCR read carries post-read corrections, `pictures`
below, ruled in DECISIONS "2026-11-13 — The JJ's scenario pictures are read by
OCR at import, with post-read corrections"):
`{"joinSpace": [i]}` insert a space between adjacent runs; `{"mergeHyphen": [i]}`
merge across a line-break hyphen; `{"drop": [i]}` discard a decorative run.
Indexes are run-ordinals *within the instruction's box* (geometry-stable).

### `pictures`

A book cookbook's top-level `pictures: { "<page>": {...} }` is the read extraction
for the one picture on a page, compiled from a `kind.picture` row
(`register/<book>/`, id `<book>.picture<page>`, named `Picture <page>`, the
extraction in the row's `picture` block) and used by every `ocr` instruction on
that page. An entry row that reads through it carries `ocr: {<field>: <then>}`
in place of an anchor; `<then>` is the instruction's `then`, with `unread`
beside it.

```jsonc
"pictures": { "417": {
  "size": { "w": 1342, "h": 1034 },      // the reference copy's decoded sample size; every box below is in these samples
  "box": { "x": …, "y": …, "w": …, "h": … },   // where the page places the picture, top-origin page points
  "read": [ { "box": {x0,x1,y0,y1}, "psm": 3 } ],   // reading order; upright source samples; psm explicit
  "corrections": [ { "box": 0, "find": "…", "flags": "g", "to": "…", "hits": 2, "pile": "a", "glyph": "fire" } ]
} }
```

- **Reading.** `scripts/importer/picture-text.mjs` opens its own pinned copy of the
  PDF from the session document's bytes (`doc.getData()`), takes the raw samples
  of the one picture the page places at `box` (`placementAt`; the field is a miss
  when none or several lie there, or the extraction has no `box`; the position,
  not pdf.js's XObject name, because those names shift with the pages a document
  has evaluated before), scales them 2×, cuts each box padded by 4 source samples
  and reads it at its `psm` through `ocr.mjs`. A picture that decodes at another
  size than `size` is read too: the cut is scaled by actual ÷ `size` on each axis
  and the read's boxes divided back, so corrections and `then` boxes apply in
  reference samples. The compiler finds `box` by `size` on the reference copy; a
  page placing two pictures of that size has the row author it. A page is read once per document and its
  corrected lines are kept as long as the document is; the engine and the pinned
  copy close when idle and on `closePictureReads()`.
- **Runs.** A box's lines are its read words joined by single spaces; the box's
  text is its lines joined by newlines, and its `corrections` run on that text
  in list order, each on the previous one's output, as JS `replace(new
  RegExp(find, flags), to)`. The corrected text is split on newlines again: line
  *i* keeps raw line *i*'s bounding box, a line past the raw count keeps the last
  one's. Each is one run `{str: text + " ", x: left edge, y: vertical centre, w,
  h}` in reference samples. The scale, padding and this derivation are constants
  because the corrections are fitted on them. Line-end word breaks are the text
  op's `fixes.mergeHyphen`.
- **Corrections.** `box` indexes `read`; `to` never contains a newline and may use
  `$1`–`$9`, `$&`, `$$`; `flags` is a subset of `gimu`; `hits` is the number of
  matches with `g` forced at that point in the list (1 without `g`), held
  against the author's read at compile and a live read at verify, never at
  import; `pile` is `a`, `r`, `b` or `c`, the IP review's index; `glyph`, a
  `damageGlyph` key, marks a correction that writes that key where an icon's
  misread stands, so `to` less its references equals it. A `find` holds the
  engine's misread of an ordinary word, at most two ordinary anchor words and
  shape classes, never a proper name or a figure.
- **Checks.** `tools/importer/lint-register.mjs` holds the extraction's shape and
  every `ocr`'s page; `tools/importer/compile-picture.mjs` checks the extraction
  against the author's read, a LOCAL-ONLY file written by
  `tools/importer/ocr-author-read.mjs` under the path `OCR_READS` in
  `reference-lib.mjs` (boxes inside the samples, every `hits`, no match across a
  line, each entry's `then` replayed over the corrected lines meeting its kind's
  test, a hashed `heading` reading back to its hash, unselected lines reported); `tools/importer/verify-cookbook.mjs` recounts every
  `hits` on a live read and replays the entries (`VERIFY_NO_OCR=1` leaves both
  out).
- **Authoring.** `tools/importer/ocr-kit.mjs` (never shipped; its header is the
  usage) fits an extraction: box proposals from a whole read, an in-order score
  against the wiki oracle in both directions, per-correction fired/idle and
  `hits`, the stat lines' figures with their boxes, crops of the picture to
  check a figure by eye, and the pixel to page-point map of the placed picture
  for a scene's `crop` and `places[].at`. Everything it writes holds page text
  and lives under `OCR_READS`; the console carries counts and indices.

**Executor contract:** pure lookup + mechanical execution; no heuristics, no
promotion, no writes. Inputs: cookbook + the seat's opened PDF. Output: the
node's extract JSON (values, typed blocks, `{text,key,ref}` triples). Every
failure degrades to a stub or plain text — the executor cannot throw on
content.

## Claims and coverage (pipeline-facing)

Each instruction's boxes are its **claim** on the page. Verify replays every
entry of a page and reports **residue** — body items claimed by no instruction
— and cross-entry double-claims. The cookbook may include a per-page
`skips: [ { box, reason } ]` list (recorded page furniture: letter-divider
ornaments etc.) so residue can reach zero honestly.

## Size & loading

Per-book files so a binding lazy-loads only connected books; `registers.json`
always loads (it is small: tables + def nodes). Everything is plain JSON,
committed, shipped in the release zip, and lint-gated (`tools/lint-register.mjs`
caps every literal at 60 chars and whitelists every key).

### `values`

A definition entry may carry `values`: the numbers its OWN passage states about
itself — an armour's class, a weight, a price. Each spec names the field it
fills and a `from.pattern` locator; the compiler ships the locator and the field
name, never the number, and the executor runs the pattern over the prose the
seat's own book yielded (the frozen `effects` op and its all-or-nothing
materializer, so a spec that half-matched is dropped rather than shipped looking
complete). A field is therefore the book's number or absent — never a default
wearing the book's authority.

A field name may name the UNIT the page states the value in where the page and
the schema disagree on one: `weight6.stone` and `weight6.item` both fill
`weight6`, which counts sixths of a stone. Converting is a change of unit, not
of value; the binding does it (`locatedValues`).

Distinct from `variation`, which uses the same machinery for the opposite thing:
a variation's numbers are what a difference MOVES, these are what a thing IS.

### `aliases`

A definition entry may carry `aliases`: other names the BOOKS print for the same
thing (`Art/Craft` is also printed `Art` and `Craft`; `Fighting Style
Specialization` is also printed `Fighting Style Spec.`). They are authored in
the register, compiled onto the entry, and read by the name resolvers so a
printed short form binds to the definition that owns it.

The bound: an alias may only give another printed surface to an entry this
module already ships. It never introduces a name for something the module does
not ship, and never collides with another entry's name or alias —
`lint-register` refuses both. Authoring rules are in [PIPELINE.md](PIPELINE.md).
