# Influence & reactions — decision record

Why this feature is shaped the way it is. How it behaves *now* is
[MODEL.md](MODEL.md).

Entries are dated and append-only. A superseded entry stays, marked.

---

## 2026-09-02 — the attempt ladder and the wage ladder are imported, not shipped

**Ruled: both were IP leaks and are gone from the shipped artifact.**

`INFLUENCE_TIME_STEPS` paired six attempt rungs with six `ACKS-INFLUENCE.time.*`
strings, and `lang/en.json` ships. That is the wrong side of the line twice
over: a ladder of rungs a reader picks from is a TABLE OF OPTIONS, content
whatever it is made of, and the strings stated what the BOOK says rather than
what the FIELD does. `HENCHMAN_MONTHLY_WAGE` — a frozen array of printed prices
— sat in the same file and is fixed with it.

**What ships is the procedure, and only that.** An influence attempt can be
repeated; the first step is the initial reaction, which SETS an attitude rather
than shifting one; each later step is a further attempt; a bribe may be offered
and its size is keyed to what the target is worth. None of that is printed — it
is the rule being performed.

**What arrives registered** (`lib/tables.mjs`, doc `influence`):
`tables.attemptTime`, which carries how many rungs there are and what each
costs, and `tables.henchmanWage`. *The `henchmanWage` half is superseded by
"A bribe is priced off the imported wage and pay-period ladders"
(2026-11-05).*

**Degradation is honest, never invented.** With nothing registered the ladder
still runs: a rung is labelled by its own ORDINAL, a fact about this tracker
rather than a fact from a page, and no time is quoted because none is known.
`maxAttempt` is null in that state, so the tracker does not cap at a limit
nobody supplied, and the bribe fee is left blank for the Judge to name.

**Rejected: keeping the printed values as a fallback sample.** `lib/tables.mjs`
has forbidden that since the extraction program, and for this exact reason — a
fallback is how a printed table survives being registered.

**Cost:** a world that has not imported this table sees ordinals where it used
to see times, and an uncapped attempt counter. That is the shape the whole
family already has: the procedure ships, the numbers come from the GM's own
book.

---

### A stand-in power is claimed by the box it fills, and named once (2026-08-03)

Hotfix 1.3.2, completing the entry below. Claiming by NAME could not reach a
power standing in for a proficiency (`actsAs`), because such a power is named
for itself — "Command of Voice", never "Diplomacy". Four shapes exist and only
one leaked: a power whose effect carries the reaction change was already
claimed for its item, but one carrying `actsAs` and no change of its own, with
its number in the abilities model, ticked the box AND added its own row. So the
claim reads stand-ins too, gated by `CORE_PROFS` — the same list that ticks the
box, so a power standing in for anything else claims nothing and keeps its row.

The rename moved with it, from the view into the config. `#buildGroups` renamed
the box after the power while `#activeModifiers` localized the static label, so
the dialog said "Command of Voice" and the chat card said "Diplomacy
proficiency" about the same +1. One label, stamped once at build time, is read
by both. Holding the power AND the proficiency still shows the proficiency's
name: one non-stacking capability, called what the book calls it.

---

### A proficiency row wins over the same item's effects (2026-08-03)

Hotfix 1.3.1. A character holding Diplomacy opened the roller at **+2**, and one
holding Diplomacy and Mystic Aura at **+4**, where the book says +1 and +2.

One ability reaches the roller by three routes: `PROFICIENCY_MATCHERS` detects
it by name and fills a static checkbox, an Active Effect on it can speak, and
the abilities effect model can speak. The dual-source reader (phase 4, 0.11.0)
deduplicated the last two against each other and left the first out of it — and
those were the two that collided, because an audited content import gives
Diplomacy exactly the +1 its static row already offers, unconditional and
non-situational, so both arrived pre-ticked.

The static row wins, and the claim is settled per page:

- It carries the mechanic somebody read against the page; the effect row may be
  a machine draft.
- The mutually exclusive tone set is modelled on those rows (`exclusive` in
  `INFLUENCE_MODIFIERS`), so letting an effect row carry the bonus instead would
  let all three tone proficiencies stack again on the hiring page — undoing that
  rule by a route it cannot see.
- Per page, because which proficiencies get a row differs by page: Performance
  has one only on Seduction, and Beast Friendship, Folkways, Animal Husbandry
  and Bribery have none anywhere. Claiming by matcher key would delete their
  modifiers rather than deduplicate them — a silently missing bonus, which is
  the worse failure of the two.

Rejected: making the name match a fallback, the way the henchmen feature does it
(`collectEffectModifiers` recovers a named proficiency only when the item
carries no effect of its own). That is right where the name match has no other
home, and wrong here, where exclusivity, the bewitched kicker and the bribe fee
all hang off the static rows.

Unchanged by this fix: the roller still does not infer tone from an ability's
name. An effect declaring no `tones` is offered on every tone page, because tone
scoping is the authored spec's to state and not the roller's to guess.

---

### Sheet injectors gate on the document, never on `.actor` (2026-08-02)

The header button and the Notes-tab Relationships section resolve their subject
from `app.document`, and require it to be an Actor of type `character`. Reading
`app.actor` first — the previous gate — is what broke.

`renderApplicationV2` offers every ApplicationV2, and an owned Item's sheet
exposes `.actor` as its *owner*. So an owned item's sheet passed the character
test, and the Influence button was being injected into item sheet headers.
The same window then failed the Notes-tab lookup and tripped the one-shot
"no Notes-tab host found" warning, which latched for the rest of the session
and read as "the section never renders" — while the section was in fact
rendering correctly on every character sheet all along. The reported symptom
was the warning, not the feature.

Rejected: narrowing the hook registrations to `renderActorSheetV2` alone. The
three registrations exist so the system's minified sheet class name can change
freely, and the correct gate makes the broad hook harmless. This matches the
gate the equipment injectors already use.

A second guard follows from the same rule: a character sheet with no primary
tab strip (the Follower Card, this module's location sheet) has no Notes tab to
extend, and returns silently. Only a sheet carrying the strip is expected to
host the section, so only that case is worth warning about.

---

### Racial and cross-species reactions ship strict-RAW (2026-07-16)

Shipped as `racial.mjs` plus roller integration, compendium items and settings.

**No invented human/elf/dwarf penalty.** Core states none, so none is shipped.
Only cited mechanics: the Inhumanity tiers, the optional BTA caste effects,
type-scoped powers, and the hard-hatred notes.

**A campaign relations registry, and it is not symmetric.** A campaign registers
its own inhumanity matrix through a hook/setting and it auto-applies. Entries
need not be symmetric — dwarf→elf may differ from elf→dwarf, and forcing symmetry
would have made half the interesting cases unstateable.

Deltas from the original plan, both deliberate: the BTA caste effects ship gated
by the `enableBtaCaste` world setting (default on), and the relations row renders
as its own "Racial relations" group rather than folded into "Both".

**Out of scope, deliberately.** No automation of caste *clan* identity —
own-clan bonuses stay situational checkboxes, because the data model carries
no clan field. No forced auto-Hostile result for the MM's hard-hatred pairs
(dwarf↔goblin sentries, gnome↔kobold) — the roller adds a RAW note to the
chat card and leaves the call to the table, per the no-inventions policy.
Slavery, liberation and troop-scale racial availability stay with henchmen.

---

### Modifiers are offered, never asserted (founding)

The dialog is a recipe, not a rule. Situational modifiers are toggles the table
resolves, not silent additions, because whether a modifier applies is a judgement
about the fiction that the module is not in a position to make.

A mechanic not yet read against the printed page is badged **unaudited** in amber
rather than red: it is probably correct and is genuinely offered, and colouring
it as an error would be a stronger claim than the module can support in either
direction.

---

### An unknown is not a modifier (founding)

An `auto` source whose input cannot be resolved is **skipped**, not scored as
zero. Zero is a claim that the modifier applies and happens to be worth nothing;
skipping is the truthful statement that the module could not tell.

---

### Alignment is translated at the boundary, not renamed (founding)

This feature keeps its own alignment token set (`law` / `chaos` / `neutral` /
`other`), baked into published effect flags, and translates at its boundary to
the shared vocabulary's `lawful` / `neutral` / `chaotic`.

The shared library deliberately ships **no** `normalizeAlignment` fold: with this
feature translating at its own edge there is no live consumer for one, and a
primitive with no consumer is a dead primitive.

---

### The subject of an effect is carried, not folded in (founding)

The roller resolves ONE actor's social roll. An effect aimed at an opponent or an
ally is not a modifier on that roll, and storing it as one is exactly the
inversion the subject field exists to prevent. It is carried through rather than
discarded so an opposed mode can use it — see [../ROADMAP.md](../ROADMAP.md).

---

### The example proficiency compendium is retired as superseded, not as an IP leak (2026-07-19)

The 23 hand-built items in `packs/proficiencies` (Diplomacy, Intimidation,
Beast Friendship, the Inhumanity tiers, the BTA caste items, and the rest) are
unshipped: removed from the manifest, the repo, and the release artifact.

**Why removal, and why now.** Not because the content was unsafe — ACKS II
proficiency and class-power text used in-app is covered by the ACKS II App
License and was vetted as legitimate. It goes because the module is handing
this job to acks-lib + acks-abilities + acks-importer, and a module should not
keep shipping a placeholder compendium that its own successor exists to
replace — it invites a GM to install duplicate copies of abilities the
importer will bring in properly. Reference copies are kept at
`acks-influence/compendium-reference/` on the rules shelf because the effect
*structures* remain the specification the importer's authored specs should
reproduce, kept out of the repo so no second copy drifts from what the
importer eventually produces.

**Rejected: framing it as IP remediation.** An earlier pass read this as a
leak and flagged `tools/ip-scan.mjs` for missing it under its prose-length
threshold. Wrong premise: app-licensed mechanical text belongs in packs, and
tightening the scanner to fire on ordinary item descriptions would raise false
positives on permitted content for no real gain.

**Git history purge is a hygiene pass, deferred until the replacement is
fully in place** — not urgent containment, and no reason to retract the
published `v0.9.1` asset in the meantime.

Functionally this was a real gap for a while: dropping the compendium with
nothing reading the abilities model yet would have blinded the roller to
every effect-granted modifier. That gap closed once influence grew a reader
for `flags["acks-extras"].extras.effects` (imported abilities now drive the
roller, unaudited entries badged and never pre-ticked); what remains is not
architecture but the importer's own audit sign-off burn-down, tracked in that
repo.

### Three morale subsystems, never conflated (2026-08-18, recorded from the 2026-07-19 correction)

ACKS has three morale subsystems that look alike and are not: **Monster
Morale** (RR 307-308, encounter scale — this feature's `morale` mode), **Unit
Morale** (RR 468, mass combat — formation's domain), and **Domain Morale**
(JJ, campaign — out of scope). **The RR 436 morale modifier (commander's CHA
+ Command + prowess) applies to the Unit table ONLY** — RR 436 says so
explicitly, and adds that it does not affect Unit Loyalty either. Adding it
to an RR 307 roll inflates every encounter morale check; this was mis-built
once before the extract corrected it. Monster Morale mechanics to hold:
2d6 + morale rating (−6…+4), bands 2−/3−5/6−8/9−11/12+, the seven suggested
modifiers come in **ladders, not sums**, no natural-2/12 clamp is stated
(unlike Hireling Loyalty, RR 166), and PCs never roll it — they choose.
Hireling Obedience (RR 167) is a fourth, separate morale-based roll.
Full text: LOCAL-ONLY extract `acks-influence/` on the rules shelf §8.

### Stripping a printed magnitude from a label without migrating its constant is a regression (2026-09-03)

**Ruled:** the pass that removed every page citation from `lang/en.json`
stopped at the citations and left the printed magnitudes standing — "Apparent
level difference (−1 per level)", "Judge's adjustment (±2)", the 25
`ACKS-INFLUENCE.mod.*` labels of ROADMAP §1 and the 22 `ACKS-HENCHMEN` ones
beside them.

**Why, given the doctrine puts both on the far side of the line.** For these
rows the label is the *only* disclosure. The number in the parentheses is not
a second copy of a constant the user could otherwise see; it is the sole place
the applied figure is stated, and the code applies it either from a hard-coded
constant or from a value the row pre-fills. Deleting the parenthesis therefore
does not stop a printed number reaching the reader — it stops the reader
learning which number is being applied to their roll. The label and the
constant have to move together: the row loses its magnitude in the same change
that makes the magnitude arrive registered, so a world with no imported table
shows no figure and says so, and a world with one shows the reader's own.

**What it cost.** A release that removes every citation still ships the
magnitudes, so `ip-scan` reporting clean is not the same as the feature being
clean, and this entry is the standing reason. The order is forced, not
preferred — the alternative ships a UI that silently applies undisclosed
printed numbers, which is worse than one that prints them.

**Amended the same day.** The citation half was reversed by owner ruling
(template `DECISIONS.md`, 2026-09-03): a page reference reproduces nothing and
ships. 6.3.0 therefore keeps every reference it had and removes only the
figures beside them. That strengthens this entry rather than weakening it — a
label reduced to "Apparent level difference (RR 168)" still tells the reader
where the applied figure is printed, which is the disclosure the magnitude was
carrying. The magnitudes still have to move together with their constants; the
reference is what makes their absence survivable in the meantime, and the 22
`ACKS-HENCHMEN` labels below have no reference to fall back on because they
never carried one.

### A hand-added Active Effect overrides an imported ability's own extras (2026-09-22)

Recorded from the comment on `skipItemIds` in `scripts/influence/ability-effects.mjs`.

**Ruled.** An item carrying both an Active Effect and imported extras would
otherwise be counted twice. The Active Effect wins: a GM who hand-added one to
an imported ability meant to override what the import classified.

### A tone mismatch is filtered at the page, not in scopeApplies (2026-09-22)

Recorded from the docstring on `effectRowsForPage` in `scripts/influence/actor-data.mjs`.

**Ruled.** A page with no tone of its own passes `tone: null`, which leaves a
tone-scoped row undetermined rather than excluded: it is offered, not
asserted. A tone mismatch on a page that has one is a filter in
`effectRowsForPage`, not in `scopeApplies`, so a mismatched row does not
silently vanish from a page where the GM may still rule that it applies.

### An unregistered external mode is excluded, not leaked (2026-09-22)

Recorded from the docstring on `isReactionMode` in `scripts/influence/constants.mjs`.

**Ruled.** An external mode counts only when `EXTERNAL_MODES` registers it as
reaction family. A mode the check has never heard of answers false rather than
inheriting the modifier, so a family added later without being priced stays
silent by exclusion, never by leak.

### A page reads its subject's own effects, not the roller's (2026-09-22)

Recorded from the comment in `#buildModConfig` in `scripts/influence/influence-app.mjs`.

**Ruled.** The effects that feed a page are usually the rolling actor's, but a
morale or obedience check is the creature's own, and reading the roller's
effects there would apply an employer's powers to the hireling's nerve.

### Opening the roller stays synchronous so a constructor throw reaches the caller (2026-09-22)

Recorded from the docstring on `openInfluenceApp` in `scripts/influence/module.mjs`.

**Ruled.** The hook call is synchronous, and a constructor throw must reach the
caller as a real exception, not a rejected promise: a consumer that opens this
app first and falls back to its own dialog on failure (the henchmen feature's
loyalty and obedience rolls) wraps the call in a plain `try/catch`, which only
a synchronous throw satisfies. The return value is still what `render`
returns; only the throw is synchronous.

### A hidden resolve trusts the player's externally-injected modifiers, never re-derives them (2026-09-22)

Recorded from the docstring on `resolveExternal` and the comments on the externally injected modifiers in `scripts/influence/influence-app.mjs`.

**Ruled.** `payload.externalModifiers` is carried verbatim from the player's
dialog rather than re-derived by firing `HOOKS.INFLUENCE_MODIFIERS` again on
the GM client. Those figures were already rendered read-only to the player
before the roll, so trusting them back costs nothing a re-derive would guard
against, while re-firing the hook cannot promise the identical list if scene
state moved between opening the dialog and clicking roll. The invariant: the
resolved roll's modifier list equals what the player saw.

### External modifiers stay read-only and unmasked (2026-09-22)

Recorded from the comment on the externally injected modifiers in `scripts/influence/influence-app.mjs`.

**Ruled.** The injected rows are read-only, because their value comes from
where the party stands rather than anything typed in the dialog, and
disagreeing with their own source is worse than not being editable. They are
not target-derived, so they carry no target secret and are never masked.

### An opposed contest has no printed band and moves no tracked attitude (2026-09-22)

Recorded from the OPPOSED-mode comments in `scripts/influence/influence-app.mjs`.

**Ruled.** In an opposed contest the target rolls their own stack against the
influencer's, and each side keeps its own modifiers, which is why the resolver
carries a subject at all: an effect aimed at an opponent must not fold into the
roller's total. The contest reports who prevailed and by how much and moves no
attitude, because the book prints no band for an opposed reaction, and
inventing one would be inventing a rule.

### History the source comments carried, recorded (2026-09-22)

These were written into code comments as the reason a guard exists. The
comments now state the guard; the story is here.

- **A change key names its roll family.** One effect may carry several changes, which is how a rule that spans roll families is expressed. Before this, every effect was implicitly a reaction effect and the loyalty page had to include all of them or none, so a Diplomacy bonus leaked onto loyalty rolls, or an ability spanning several families silently failed to apply to some of them.
- **`hitDiceOrLevel` anchors the hit-dice parse.** An earlier parse took a die size for a rating, reading a "d8" as 8.

### A page's bands may arrive with the call, and its bribe basis too (2026-09-29)

The markets feature's assessment day is a reaction-style throw whose outcome
column is imported per world, not printed structure this feature could carry.
Three seams were opened rather than a markets-owned copy of the roller:
`bands: "ctx"` reads the column from the caller's bag (a page without one
refuses to roll, with a warning naming the mode), `ctx.bribeBasisHd` prices a
bribe for a target with no hit dice, and the roll-complete payload carries
`bribe: {level, fee}` so the consumer charges what the page priced. The page
still moves no gold: `#maybePayBribe` stays a core-tone matter, because an
external page's consumer knows where the fee goes (the market, here) and the
roller does not. Rejected: a fourth seam letting a consumer supply the whole
modifier stack — the point of hosting the roll here is that the stack is this
feature's. `apiVersion` 9.

### The morale pages read the Judge's table, and post with no result when it is absent (2026-10-01)

**Ruled** (owner, 2026-10-01: every morale roll is in scope, so the modifiers
applied to it are visible and the Judge can audit them). The `morale` page
(RR 307) and the `obedience` page (RR 167) carry their rows, which rows are
ladders, and their result names. Every figure, every result edge and the
wording of every rung arrive from the `morale` ruledata document, which a
recipe reads off the Judge's own pages. A row the world has not read is a
typed field with a badge, and a page with no result column still rolls: the
card lists what was applied and the total, and names no result. The system's
own morale roll opens the page (`docs/lib/DECISIONS.md`, "One owner for the
morale roll, and the page is a provider's"), and so does a group actor's
context menu. `apiVersion` 10.

This is the move the 2026-09-03 entry above requires, made for these two
pages: each label lost its magnitude in the change that made the magnitude
arrive registered.

**Rejected.**
- *A Unit Morale page (RR 468) for a group actor.* `docs/DECISIONS.md` §15
  puts the battle rules out of scope, and the 2026-08-18 entry above assigns
  that table to mass combat. A hired group rolls on the RR 307 page with its
  command morale.
- *Refusing to roll without a result column,* as `marketAssessment` does. That
  page's consumer acts on the band; these two exist to show the arithmetic,
  and a Judge holding the book reads the result off it.
- *Rung wording in `lang/`.* A rung's wording states its condition, which is
  the page's sentence. The label names the row and cites the page; the rungs
  read as the Judge's copy prints them.
- *Storing a chosen rung's figure.* Two rungs may print one figure, and a rung
  may print zero; the option's position is the only key that tells them apart.
- *Moving the insist penalty in the same change.* The henchmen feature applies
  it from a constant and prints it on a button; the two move together or not
  at all, and neither is this page's. `ROADMAP.md` §4.

**What it cost.** An upgraded world shows typed fields and names no result on
both pages until the Judge imports the `morale` tables, where 9.7.0 showed
ladders and a band. An obedience roll with no result column cannot recognise a
refusal, so the henchmen feature's insist card does not follow it
(`ROADMAP.md` §4). A rung's wording is whatever the reader's text layer
yields, read between the row's own edges; a page that extracts badly words a
rung by its figure alone.

### A bribe is paid in the payer's coin, to the target or to nobody (2026-10-01)

Under docs/lib/DECISIONS.md, "Currency is one stack with one count, weighed
by how many make a stone (2026-10-01)".

**Ruled.** The fee leaves the roller's purse through the lib: a transfer to a
target the seat may write, a sink otherwise. The fee is planned over every
coin the payer holds.

**Rejected.** The row named Gold as the purse: a payer holding the fee in
another coin could not pay, and a world whose coin is named otherwise never
could. A reach gate between the two: they are in conversation.

**What it cost.** A bribe to a target the seat cannot write destroys the
coin, as before. The card still names the fee where the purse fell short;
the warning says it was not paid.

### A bribe reaches a target the seat does not own, and the card states what was paid (2026-10-01)

Amends "A bribe is paid in the payer's coin, to the target or to nobody
(2026-10-01)", ruled the same day: both lines of its cost are superseded. The
new evidence is docs/lib/DECISIONS.md, "Coin is kept in stores, and a holder
states their order (2026-10-01)", which gave a seat a way to pay somebody it
cannot write, and a card read back after a purse fell short: it said "Bribe:"
and the fee, over a roll whose coin had not moved.

**Ruled.**
- *A target that is an actor is paid.* The fee is a transfer wherever the
  seat may write the target or a GM is connected to; the lib relays it. The
  coin leaves the world only where there is no target actor, or nobody to
  write one.
- *The card states a bribe only when coin moved*, as one line: the fee, the
  payer, and the payee where there is one.
- *The fee follows the payer's coin order* inside the world's standing reach,
  as any payment that states no place does.

**Rejected.** Naming the fee on the card with a note that it went unpaid: the
card is what the table reads back later, and a fee on it reads as paid.
Stating a reach for a bribe: the two are in conversation wherever they are.

**What it cost.** A bribe whose fee cannot be covered still counts its
modifier on the roll that was made; the warning is the only sign
([ROADMAP.md](ROADMAP.md)). A hidden target's roll is resolved at the Judge's
seat, so that warning shows there and not to the player who offered.
*Superseded 2026-11-11: see "A bribe the payer cannot cover is left off the
roll".*

### The hiring page reads the Judge's table, and a proficiency box is worth its holder's own item (2026-10-16)

**Ruled** (owner, 2026-10-16: the most rules-accurate solution). The `hiring`
page (RR 162) ships its rows, its result names and no figure. Its result
column and the two per-count penalties arrive in the `influence` document's
`hiringOffer`, which a recipe reads off the Judge's page; the henchmen
feature's own hiring throw reads the same table, so the hosted page and the
fallback cannot disagree. Without the column the page refuses to roll, as
`marketAssessment` does: a hire applies the result. The Diplomacy,
Intimidation, Seduction and Mystic Aura boxes on the hiring and market
assessment pages are `held`: drawn only for a roller who holds the
proficiency, worth what that roller's item carries for the page's family.
An opener's effects from keys this feature does not read arrive as
`ctx.offeredModifiers`, and a note about one item carries its id so a held box
drawing that item silences it. `apiVersion` 11.

This amends "A proficiency row wins over the same item's effects
(2026-08-03)" on these two pages: the box still wins and claims its item, and
the exclusive tone set still rides it, but its figure is now the item's.

**Rejected.**
- *A figure on the box, used where the item carries none.* That is the shipped
  value the doctrine forbids; such an item draws a typed field with a badge.
- *A box for every roller, ticked only for a holder.* A roller who does not
  hold the proficiency brings nothing to the throw, and a box worth nothing
  invites a tick that means nothing.
- *Posting with no result, as the morale pages do.* Their consumers act on
  nothing; the hiring page's consumer hires, refuses or records a slander.
- *Reading the henchmen feature's change keys here.* The opener knows which of
  its effects the page has not already read; this feature does not, and would
  count a reaction effect twice.

**What it cost.** An upgraded world's hiring page, and the henchmen throw
beside it, refuse to roll until the Judge re-imports the Revised Rulebook's
tables. A character holding a tone proficiency whose import located no value
types the figure off the page. The three tone pages still offer their
proficiency boxes at a shipped figure ([ROADMAP.md](ROADMAP.md) §3).

### The loyalty page's apparent-level figure is read from a table its row names (2026-10-23)

**Ruled.**
- *The figure is printed and arrives through the importer.* What each level
  of apparent difference costs the Hireling Loyalty roll is read off RR 168
  into the `influence` document's `apparentLevel` table, by the `influence`
  recipe. The row held it as a `factor` literal, and its label stated it too;
  both are gone, and the figure is shown beside the label once read, as on
  every printed row.
- *The row names its table; the mode does not.* `modeRows` reads a row's own
  `printed` / `printedDoc` before the mode's. A mode naming a table means its
  result column is that table's: the page reads its bands from it, refuses to
  roll without them unless it posts without bands, and shows the
  waiting-on-import notice. The loyalty page's column is its own `bands`, so
  none of that applies to it, and one printed figure on it does not make it a
  printed page.
- *Unread, the row is typed by hand.* It carries the *unread* badge, as every
  unread printed row does; the page shows no notice, because nothing else on
  it waits on an import.

**Rejected.**
- *Naming the table on the mode.* The page's bands, its unread notice and its
  refusal to roll all key on the mode's table; each would have needed a
  second condition to keep reading the mode's own column.
- *The figure in the henchmen feature's `wages` document.* This page is its
  reader, and the hiring page beside it already reads the `influence`
  document; the henchmen feature reads the figure from there, as it does the
  hiring figures.

**What it cost.** Until the Judge imports the Revised Rulebook's tables, a
henchman's loyalty roll types the apparent-level penalty by hand. A world that
imported before this change is named in the missing-tables notice.

### A bribe is priced off the imported wage and pay-period ladders (2026-11-05)

Supersedes the `henchmanWage` half of the 2026-09-02 entry. That table was
read here and no recipe ever wrote it, so the bribe fee priced at nothing in
every world, and a blind offer of any coin met every tier's price of nothing
and bought the top bonus. The pay period each tier costs (a day, a week, a
month or a year, by Bribery) was also a printed ladder written into
`#bribeTiers`.

- *The wage is the henchmen feature's.* `henchmanMonthlyWage` reads
  `henchmen/rules/wages.mjs` `henchmanWage`, whose ladder Rules tables
  imports, rather than a second copy in this document. The ladder's principal
  reader is the henchmen feature, the converse of the loyalty figure's case
  above. A level is held to the ladder's own rungs, where it was held to a
  rung written in source.
- *The periods are the signing bonus ladders.* The book prints one pay-period
  ladder three times: in the hiring rules (RR ch. 4, the signing bonus), in
  Bribery's entry (RR ch. 3) and as the Cost of Bribes table (RR ch. 6,
  "Offering Bribes"). The importer reads the first two as `wages.signingBonus`,
  so a tier's cost is `signingBonusCost`, the same function the recruit
  dialog prices a signing bonus with. Its rounding is up where the bribe's
  was to the nearest; no world ever priced a bribe the old way, so nothing
  it showed moves.
- *Unpriced, nothing is bought.* With the wage or a period not imported,
  `#bribeTiers` is null: the fee is 0 for the Judge to name, a blind offer
  buys no bonus (so no coin moves, as for any bribe of no bonus), and the GM
  seat is told why.
- *The fee says where it came from.* Its tooltip names the tier's period, the
  level and the wage it was priced from, with both pages, or that it was named
  by hand, or that nothing prices it.

**Rejected:** a capture of the Cost of Bribes table itself. It holds the
figures the two captures already read; it would let the cite name the bribe's
own page, and that is `ROADMAP.md` §3.

**What it cost.** A bribe's cite names the hiring and Bribery pages, not the
bribe's.

### A bribe the payer cannot cover is left off the roll (2026-11-11)

Amends "A bribe reaches a target the seat does not own, and the card states
what was paid (2026-10-01)", whose cost it removes and whose rejection of an
unpaid note on the card it narrows. The new evidence is the live walk of
`TESTING.md` 8b (ledger T-0267): a payer who could not cover the fee was
warned and paid nothing, the card carried no bribe line, and the roll was
still made with the bribe's modifier counted.

**Ruled** (owner, 2026-11-11, option a). The bribe is checked before the roll.
With a payer who cannot cover the fee — no coin to pay with in the reach the
payer's order names, or a seat that may not write the payer — the tier goes
back to none: its modifier is not in the total or on the card's list, the
seat resolving the roll is warned, and the card carries a note that the
bribe was not paid. A player's roll against a target they cannot observe is
checked on the player's seat as well, so the player hears it before the
Judge's seat resolves it; the Judge's seat checks the same coin again.

**Rejected:** naming the fee on the card as unpaid (the 2026-10-01 rejection
stands: a fee on the card reads as paid, so the note names the payer and no
figure); refusing to roll (the owner's ruling keeps the roll); checking only
at payment time (the roll has already counted the modifier by then).

**What it cost.** The check reads the coin's value in every store the payer's
order reaches, not the change a payment could actually make; a fee that is
covered in value yet cannot be made in coin still warns at payment and still
counts its modifier. A roll with no influencer has no purse and is not held
to one.

### The tone pages read their figures from the imported page (2026-11-11)

Closes ledger rows T-0094 (the `mod.*` labels printed their magnitudes) and
T-0208 (no producer for them). Supersedes the ROADMAP's old section 1, which
proposed the label fix and left the figure's source open, and removes the cost
the 2026-09-03 entry and the hiring-page entry's last paragraph record (the
tone pages' labels and proficiency boxes at a shipped figure).

**Ruled** (owner, 2026-11-11). Every figure beside a diplomacy, intimidation
or seduction modifier is read at import from the Judge's Judges Journal into
`influence.diplomacyModifiers`, `intimidationModifiers` and
`seductionModifiers`, and the roller reads it through the registry. A label
states what the row is and cites its page; it carries no magnitude. A row
whose figure is not imported renders disabled, says it is not imported, and
contributes nothing. A figure's tooltip names its origin: the imported page,
the Judge's override, or not imported.

- *A typed row stays typed.* The rows whose page prints a floor or a rate
  ("or more", "per favor") remain `signed` fields the roller types, with the
  magnitude removed from the label. The page prints no one figure for them to
  read.
- *A bribe tier is its ordinal.* The three tiers are labelled by position and
  buy the bonus their position names; the fee is the henchmen api's. A
  session's call, not yet confirmed by the owner: the ordinal is the structure
  the bribe row already ran on, and the label no longer prints the bonus.
  **Superseded** the same day by "The roller's remaining printed figures are
  read from the import": the bonus is printed.
- *An unread proficiency box claims no item.* The item's own Active Effect
  then speaks, so a roller holding the proficiency is not left with a dead
  box over a live effect.
- *A level gap needs its threshold.* The gap's floor is a figure the page
  prints, read as a quantity; unread, the row fills nothing instead of
  guessing the floor.

**Rejected:** a frozen fallback table for the unread case (the registry's rule
since the extraction program: no sample values); keeping the magnitude in the
label with a citation beside it (a citation does not launder a figure);
deleting the typed rows (they are the page's own procedure).

**What it cost.** A world that has not imported the Judges Journal loses the
pre-filled modifiers on all three tone pages until it does, and the three
pages say so above their rows. The relationship ladder, the loyalty and
irrefusable bands, the irrefusable offer's alignment figure and the age
table's year bounds still ship figures, found here and left for their own
rows (`ROADMAP.md`).

### The roller's remaining printed figures are read from the import (2026-11-11)

Retires the figures the entry above left shipped (T-0510): the relationship
ladder, the five result edges and the count each shifts a continuing roll by,
the loyalty and irrefusable result edges, the irrefusable offer's
opposite-alignment figure, the year bounds of each race's age categories, the
Mystic Aura's bewitching total, the bribe tiers' bonuses and the henchmen
feature's insist penalty.

**Ruled.** Each is a recipe-read table of the `influence` document
(`<tone>Reaction`, `<tone>Attitude`, `hirelingLoyalty`, `irrefusableOffer`,
`characterAging`, `mysticAura`, `bribeTiers`) or a value of the `morale`
document's `hirelingObedience` (`insistPenalty`), and its consumer answers null
when it is absent. The code keeps the structure: the five results and which
way each moves the ladder (`INFLUENCE_RESULTS`), the five age categories, the
three tiers as places.

- *A bribe tier's bonus is a printed value, not its ordinal.* **New evidence:**
  the Cost of Bribes table's column heads print each tier's bonus, and its prose
  states one per tier, so "a tier is its own ordinal" was a figure copied into
  structure. The select now stores the tier's place, which the henchmen api
  prices, and is worth the page's bonus. It is read whole or not at all: a tier
  left out would renumber the places after it.
- *No result is better than a guessed one.* A tone roll whose result column, or
  whose count for its result on a continuing roll, is not imported posts the
  total and the modifiers, says the table is not imported, leaves the attitude
  where it was and does not count the attempt. The roll-complete payload
  carries `band: null`. The hiring page refuses to roll with no column; a tone
  page posts, as the morale pages do, because the Judge can read the result off
  the page and the tracker has not moved.
- *A rung the page prints no modifier for adds nothing.* The middle rung of
  every tone and the top rung of Intimidation have no row on their pages; the
  old ladder gave each a figure no page prints. They answer null, and their
  tooltip says the page prints none, apart from "not imported".
- *The page's two ladder edges are structure only in direction.* A result's
  count is the page's; that the middle result moves toward Neutral and never
  past it, and that the others move toward their own end, is the procedure.
- *The loyalty page and the irrefusable offer post with no result column.*
  Their consumers act on a null outcome by applying nothing.
- *The insist penalty reads from the obedience table.* Unread, the insist
  button still re-rolls, applies no loyalty entry and warns, since the roll
  itself is not blocked by a missing figure.

**API.** `INFLUENCE_RELATIONSHIP_MOD` and `INFLUENCE_BANDS` are removed from
`api.constants`; neither had a consumer in this repo. The roll-complete
payload's `band` is now the result's position key (`result1` to `result5`)
where it was the edges' label, and is null when no result was named.
`apiVersion` is not touched.

**Rejected:** keeping the old literals as the unread fallback (the registry's
rule); a zero for a rung or a count the page does not print (it would stand in
for a value nobody imported); renumbering a partly read bribe ladder (the place
is what is priced).

**What it cost.** A world that has not re-imported the `influence` and `morale`
documents loses the attitude modifiers, the tone results and shifts, the bribe
tiers, the Seduction age count, the bewitching total, the loyalty and
irrefusable results and the insist penalty until it does. The rolls still post.
