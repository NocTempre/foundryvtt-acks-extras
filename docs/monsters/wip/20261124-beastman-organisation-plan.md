# The beastmen, captured whole (wip)

**Status: PLAN — NOT IN EFFECT.** The map for the owner's 2026-11-24 request.
Nothing below is MODEL until its slice lands. As each slice lands, its substance
moves into `docs/monsters/`, `docs/lib/` and `docs/importer/`, and this file is
deleted with the last of them (`.claude/rules/docs-doctrine.md`, wip lifecycle).
A slice that lands leaves this file in the landing change, and nothing is
appended as results: the commits say what landed.

This file ships in the repo, so it holds no printed figure, no option name and
no tribe name. The section is MM pp. 47-57. Troop roles are **R1-R7** in the
order of the p. 55 table's rows, traits **T1-T10** in the order of the p. 57
table's rows, the optional equipment **E1-E9** in the order the section prints
it, the village rows **V1-V7** in the order of the p. 54 table's rows.

It extends the encounter group (`docs/monsters/MODEL.md`, "The encounter recipe";
what is not built is `docs/ROADMAP.md`, "Groups") and does not run beside it.

## The owner's words

1. "I want the beastmen template fixed with special attention towards capturing
   everything in this document mechanically (plus arranging art correctly,
   etc)."
2. "Fixing the group actor type to handle generating a warband, assigning
   special troop types, equipment packages, spell casters, etc. Seems like the
   right approach. Many of these items generate ranged aura effects or require
   an action to activate. All of that game surface is in scope."
3. "Furthermore, creating kits (including random ones suited to matching roles
   and custom as a group, as a unit type, or as an individual) is desired."

A brief quotes these, and the agent's report restates each with one example
before building on it.

## What was checked on 2026-11-24

- **The shipped axes are right.** The library template `mm.familyBeastman`
  (Variant, Leader figures, Role, Kit; 204 cells) was read from the test world
  and its 42 leader, caster and dependant cells and six stat blocks compared
  with the six breed pages figure by figure. Every one matches the breed page.
- **Four pages reach no world.** MM pp. 54-57 belong to no cookbook entry.
  One recipe, `hookedWeapon`, reads two figures from them, and neither caller
  of `maneuverMods` passes `hooked`, so those figures are applied nowhere.
- **Two pictures are imported nowhere.** The overview page's strip of five
  captioned heads is placed 1036 by 329 samples, a ratio the `art` op's
  `maxRatio` of 3 refuses, so `mm.beastman` reads no art; and `importFamily`
  leaves the overview member before its art block either way. The p. 56 plate
  (1032 by 1134 samples) sits on a page no entry reads. The template's picture
  is the first breed's portrait. The six portraits import correctly.
- **`group.mjs` `rollBodyHp` rolls a stack's Hit Dice for every body**, so a
  printed leader's fixed hit points would not stand in a group.

## 1. Coverage matrix

**Today:** Y captured, P partly, N not. **Lands in:** R a table in the
`monsters` registry document; Rc a part of the variant's
`extras.encounter.recipe`; Ax a template axis; C a template cell; I an item; G
a field on the group. **Class:** STAND a standing figure written at
generation; GATE a modifier gated at the roll; RANGE a save, condition or part
that applies within range of a bearer; ACT activated by an action; CONS a
consumable; GEN at generation only; INFO description only.

| # | Row | Today | Lands in | Class: surface | A walk observes |
|---|---|---|---|---|---|
| 1 | Overview prose | Y, template biography (`overviewIsLore`) | — | INFO | — |
| 2 | Chance of speaking Common, by rank (per HD for leaders) | N | R | GEN: `organisation-logic` | speaker count on the stack; language on a leader |
| 3 | Head strip: five captioned heads. The owner: "They are tribes, neither" a breed's nor a trait's; this row first read the captions as traits, wrongly | Y since `78f3c109`, whole, as the template's picture | template `img` | INFO | the template's picture is the strip |
| 4-5 | Stat block and portrait, ×6 | Y, variant preset | — | — | — |
| 6 | Breed combat qualities, ×6 | P: figures folded into the stat line; the surprise part and the leader exemption are unread | I, a quality ability per breed | GATE, plus a new against-side surprise part | the surprise card lists the part |
| 7 | Breed's default split and its rounding | N | Rc | GEN | counts in the unit tree |
| 8-9 | Warrior and archer loadouts with tribe alternatives, ×6 | P: RR rows exist as Kit-axis stat cells; the MM's are unread | kit bundles; Kit option `ref` | STAND for armour; weapon items; `equipment/ammo.mjs` | an archer fires and its ammunition counts down |
| 10 | Leader sentences | Y, Role cells | — | — | — |
| 11 | Morale part while the chieftain lives | N | Rc `moraleWhileAlive` | GATE: the `morale-roll` provider reads the living leader stack | the part is gone after the chieftain falls |
| 12 | Dependant shares | N | Rc | GEN | dependant stack counts |
| 13 | Dependant figures and "fight as" | Y, Role cells | — | — | — |
| 14 | Village guard beasts | N | Rc: chance, dice, creature ref | GEN, a labelled stack where the library has no such creature | beast stacks |
| 15 | Captives per warband | N | Rc | GEN, labelled stack | captive stack |
| 16 | Caster chance (the level die is Y) | N | Rc, which pins the role | GEN; the level is rolled by `generateFromTemplate` | level in the log |
| 17 | One breed's chieftain's guard | N | Rc | GEN | guard stack |
| 18 | Spoils | Y | — | — | — |
| 19 | Encounter lines counted in units | P: parsed; the Roll and the lair refuse units (`ROLL_KIND.units`, `planLair` answers `"units"`) | Rc, unit recursion | GEN | unit tree |
| 20, 22 | Role XP; lair chance | Y | — | — | — |
| 21 | Treasure per warband | P: drawn once per monster | G hand-off | GEN: rows added to the treasure pot's deal list | one row per warband |
| 23 | Sidebar quotations | n/a | — | INFO | — |
| 24 | A leader per unit (gang, warband, lair or village) | N | procedure | GEN | leader stacks |
| 25 | Village table V1-V7 × breeds | N | R `beastmanVillage` | GEN (`source: table`) | rows in the Ruledata Browser |
| 26 | Leader table (AC with armour words, HD, hp, die or modifier) | N; the prose covers AC, HD, hp and modifier | R `beastmanLeaders`; a `table` option on Leader figures | STAND, through `leaderCell` | a leader generated with source = table |
| 27 | Optional three-way split | N | R | GEN | counts |
| 28 | Leaders take their unit's role | N | procedure plus a Judge choice | GEN | leader pins |
| 29 | Special-troop table, a band per breed | N | R `beastmanSpecialTroops`; troop Ax (`bandsFrom`) | GEN, template engine | a blank role is disabled |
| 30 | R7 | N | R, plus an Rc mount ref | GEN, `stack.mounted`; pairing at deploy is new (`lib/mount.mjs`) | the rider is attached on deploy |
| 31 | R1 | N | troop option and ability | STAND attack and AC; GATE fear immunity (`recordImmunity`); GEN kit tag and E1/E7 carry | Statblock tooltip |
| 32 | R2 | N | ability rows | against-surprise part; GATE `targetCondition` plus range plus a damage mode | the row appears only against a qualifying target |
| 33 | R3 | N | proficiency grant | GEN E2 share | — |
| 34, 36 | R4, R6 | N | troop option | STAND initiative and `avoidsurprise`; R4 waives the `charging` and `retreating` figures; R6 takes a proficiency grant | initiative card |
| 35 | R5 | N | troop option | STAND AC; maneuver parts (`maneuverMods`, generalized) | the overrun card shows the parts |
| 37 | Elite-troop sidebar | N | R | the wage reaches `unit.wageGpEach`; the battle-turn part is a page reference only (no mass combat is built) | wage at hire |
| 38 | Who may carry, by breed, role and rank | N | R per item | GEN | — |
| 39 | E1 | N | gear item | GEN carry; a new damage rider on maneuvers | a wrestle hit adds the rider |
| 40 | E2 | N | gear item with effect rows | ACT (throw, fumble), CONS; area damage, save fraction; fuse on `turn-life`; structural damage handed off | blast card, reduced on a save by the imported fraction |
| 41 | E3 | N | gear item | ACT; RANGE parts with `endsOn: attack` | the next damage roll shows the part |
| 42 | E4 | N | gear item | ACT; RANGE save → `shaken`, then an immunity window; ends when lowered or the bearer dies | prompt, `shaken`, lift |
| 43 | E5 | N | consumable | CONS heal (`adjustHp`); save → `choking` | heal; the condition on a human |
| 44 | E6 | N | gear item | STAND AC; a per-die stage in `defenses`, gated on mundane damage | the Apply card shows the reduction |
| 45 | E7 | P: `hookedWeapon` is read and never applied | flag on the item | maneuver parts | disarm parts |
| 46 | E8 | N | ammunition variant | GEN carry and cascade; on-hit save; delayed damage (new) | damage lands after the imported delay |
| 47 | E9 | N | gear item | ACT; RANGE parts for the same group | parts only in range |
| 48 | Plate, p. 56 | N | template `img`; a crop for E4 | INFO | template picture |
| 49 | Trait table, a band per breed | N | R `beastmanTraits`; trait Ax (`bandsFrom`) | GEN | a blank trait is disabled |
| 50 | One trait per warband or village | N | G, trait on the tree node | GEN | a pinned trait survives a re-roll |
| 51 | T1 | N | `variant\|trait` cells | STAND natural attacks | the attacks are listed |
| 52-54 | T2, T3, T4 | N | ability rows | GATE `outnumbering`, `targetCondition`, `combatRound`; T3's feeding is the Judge's | rows appear only under their gate |
| 55, 57-59 | T5, T7, T8, T9 | N | trait option | STAND damage, morale and AC (after the kit); T5 grants ranks; T7 waives as R4 does | tooltips |
| 56 | T6 | N | Rc | GEN beasts by HD; a note on the pot | beast stack |
| 60 | T10 | N | ability with an always-on range | RANGE save → `queasy`, then an immunity window, at reach | a prompt for an engaged human |

## 2. Data design

### a. Per-breed bands, and where the optional systems live

- **Two new single axes, troop and trait**, each with
  `bandsFrom: {doc: "monsters", table, by: "variant"}`. The band is read at
  roll time from the registry cell for that option's row and the chosen
  variant's column. `generateFromTemplate` passes a resolver to `chooseAxes`,
  so `template-logic.mjs` stays pure.
- **Opt-in.** An axis without `bandsFrom` behaves exactly as now, which keeps
  `summonVariant`, the cast dialog and the builder as they are.
- **Under `bandsFrom`:** an option with no band for the chosen variant is
  unavailable (`optionAvailable`); a roll outside every band takes the default
  and logs `gap` (the uniform fallback would invent a distribution); a
  `ROLL_PIN` lets a Judge roll an axis that names a default.
- **Gear is a multi axis**; the group generator rolls who carries.
- **Every figure is read at generation** by monsters
  (`importedOrganisation()`), as `applyGeneratedKit` reads natural armour
  class, so a Judge's override counts without a repair. The template keeps
  structure only: keys, imported labels, items, cells, art.
- **Keys** are ordinals bound to the register's paragraph anchors, as
  `hookedWeapon`'s `locate` is; a table row is matched to its rule paragraph at
  import by folding both labels; labels are minted with `keyByLabel`
  (the `bodyForms` precedent). No troop, trait or item name is in source,
  `lang/`, a test or a doc.

*Rejected:* bands on cells (every patch duplicated per breed, and an option's
own patch defeats the blank handling); bands copied onto options at import (an
override would need a repair); the registry with no axes (the builder could
not generate one creature with a role or a trait).

### b. A warband, lair or village from a family

- **Boundary.** The lib group sheet calls a `services.mjs` contract,
  `encounter-generator` v1, and monsters provides it (GROUPS.md, "Boundaries").
- **Engine.** `scripts/monsters/encounter-recipe.mjs`, pure, rng injected:
  units of units, parts carrying role, count, chance, when,
  `moraleWhileAlive`, cite and `source` (page or table).
  `scripts/monsters/organisation-logic.mjs` layers the optional rules: the
  split, a troop roll per sub-unit, one trait per warband or village, carry
  rolls with their cascades, mounts, T6. The breed prose is read by
  `importer/ecology-recipe.mjs`.
- **Stacks.** One stack per identical prototype, counts summed across units,
  each with `stack.gen = {rollKey, nodes: {nodeKey: n}, pins, fixedHp}`.
- **One mechanism for a per-body difference.** A carry roll that hits one body
  and a kit given to one individual both become a roster record whose delta
  adds the items (`materializeMembers(…, {extraDelta})`).
- **The record.** `system.generation = {rollKey, template ref, variant, state,
  context, rules {troops, traits, gear}, source, choices, tree [{key, kind,
  parent, role, trait, flags, pinned[]}], log}`.
- **Re-roll, pin, edit.** A re-roll replaces only the stacks carrying its
  `rollKey` and refuses while a body is on the map or fallen; pinned node
  fields survive; editing a node regenerates that node's stacks.
- **Needed in lib:** a printed leader's fixed hit points standing in
  `rollBodyHp`; a labelled stack with no prototype; `rollLair` asking the
  service where `planLair` answers `"units"`.
- **Judge choices where the page is silent**, each asked once and kept in
  `generation.choices`: a lone warband's sub-chieftain role when its gangs
  differ; which eligible leader carries E4 or E9; a breed page's alternative
  guard beast; the alternative loadouts; rounding of dependant shares, and
  whether missile troops count for the shares and for T9; what beasts T6 adds;
  how often E5 is used; whether E9's condition is range alone; whether a
  breed's weapon damage modifier reaches T1's natural attacks.

### c. Kits

Section 4, answer 2 widens this section: the inventory is a humanoid
monster's, opt-in, and a kit may carry stat changes and abilities beside its
items. The bullets below are the design before that answer.

- **A kit is a core bundle** (`system.itemList`, `bundles-logic.mjs`
  `bundleRows`) linking shared library items, plus
  `flags.acks-extras.kit = {stat, suits {variants, roles, troops, tags}, cite}`.
  `stat` is today's `extras.kit` payload, or null.
- **Minted at import:** one kit per breed × troop row (its stat side the
  current Kit-cell payload, its weapons resolved with `lib/weapons.mjs`
  `keyForName` against the library), and one per gear item.
- **The Kit axis stays** (`kitPresets`, `applyGeneratedKit`); each option gains
  a `ref` to its kit, so the weapons ride along at generation.
- **Three scopes.** Individual: a drop on an actor sheet runs `unpackBundle`,
  and on a group body the roster delta of 2b; the stat side goes through
  `kitArmourClass` / `kitDamage` into `extras.derived.kit`. Stack: a drop on
  the row regenerates the prototype with the kit pinned. Group: a drop on the
  header reaches every stack the kit suits.
- **Random kit** picks among library kits whose `suits` match. **Custom kit**
  is a Judge-built bundle plus a suitability fieldset.
- **Items against stat cells.** Armour stays a stat cell: core's `computeAC`
  returns early for a monster, so an armour item would do nothing or count
  twice. Weapons become items (the split needs a missile attack, and "by
  weapon" needs a die). Gear becomes items: a stat cell cannot hold an action,
  charges or a range.
- **This supersedes in part** importer DECISIONS-through-v11.14.5, "2026-11-04
  — A beastman's kit is a preset of stat cells…" (its no-items bullet), and
  qualifies importer DECISIONS, "2026-11-14 — A kit leader's damage…". The new
  evidence is the owner's words 2 and 3. The slice that lands it writes the
  DECISIONS entry and edits the "In force" row in the same change.

### d. What performs each piece at the table

Exists: standing figures by the kit precedent (the resolved hook writes them,
with `extras.derived.organisation` and `derivationTips`); gated rows through
`rollGatedModifiers`; `shaken`, `queasy` and `choking` in `conditions.mjs`;
`saveSpec`, `amountAfter`, `adjustHp`, `ends-on.mjs`, `turn-life.mjs`,
`tokenGapFeet`, `maneuverMods`.

Missing in lib:

1. Gates `targetCondition`, `combatRound`, `outnumbering`, `rangeBand`; and
   `roll-gates.mjs` `labelOf` reads only `gate.light`.
2. An against-side part in `withSurpriseConditions`.
3. A waiver of a condition row's figure inside `acMath`.
4. A per-die stage in `defenses.mjs`.
5. A delayed-damage record.
6. A reader of who stands within range of a bearer, filtered by group, side
   and kind, refreshed on turn edges and moves.
7. A carrier that runs an item's effect rows.

For 6 and 7, extending the cast engine (`cast-recur.mjs`, area rows, `endsOn`,
the effect-row editor) is plausible and unproven: `cast-spell.mjs` claims
flagged spells and leaves a monster's item to the system. Slice S7 rules on
extending it against building beside it.

### e. Two sources for leaders and villages

Section 4, answer 1 rules these differences intended. The breed pages and the
p. 54 tables differ in seven places: one breed's
sub-chieftain armour class, one's chieftain armour class, one's champion
damage, one's chieftain damage and die, one's young share, one's second
guard-beast chance, and one breed's alternative guard beast the table omits.
`leaderSource` gains a third option, `table`, its cells keyed
`variant|role|table` and filled from `beastmanLeaders`. Village parts carry
`source`, and the generator follows the template's pin. The default stays the
breed page, which is what ships today.

### f. Art

Section 4, answer 3 gives the plate to the warband generator and the overview
page's strip to the template, which is built (Results). The plate has no
reader until S12. No head is cut from the strip onto a trait, a variant or a role: the heads
are tribes' (Results, "Ruling 4 reaches S5"). A crop of the plate is E4's image. Portraits stay on their
variants, and the group's image stays the creature's.
`uploadBookPicture({stem, page, crop})` renders a page region; a crop stays
above the purchaser stamp (`CROP_LIMITS.stampLine`).

## 3. Phases and slices

Each phase is a clean session that orchestrates its own agents, on a model
chosen for the work; one slice, one agent. Every slice with a live surface is
landed and walked on `main` (`acks-branch`), by `live-tester` or by the session
itself where the agent re-delegates.

| Slice | Phase | Tree | Agent, why | Delivers; acceptance | `/design` | Needs |
|---|---|---|---|---|---|---|
| S0 | 0 | main | implementer: scoped fix | The plate as the template `img`; a repair in place shows it; portraits unchanged. **Landed `1eeef046`, walked** (Results) | no | — |
| S0b | 0 | — | this session | Ledger rows: the template picture (T-0709), the unapplied `hookedWeapon` figures (T-0710), the leader hit-point reroll (T-0711) | no | — |
| S1 | 1 | topic/beastman-organisation | implementer | `bandsFrom`, `ROLL_PIN`, no uniform fallback on a gap. Offline tests on invented bands. Dependency half | no | — |
| S2 | 1 | topic | implementer | The four tables of pp. 54-55 and 57; rows and blanks match the pages; the Ruledata Browser is the Judge tool | no | — |
| S3 | 1 | topic | implementer | proseValues for R, E and T, the sidebar, speech | no | S2 |
| S4 | 1 | topic | implementer | `ecology-recipe.mjs` breed parts. Dependency half until S4b | no | S2 |
| S5 | 1 | topic | implementer | Troop, trait and gear axes; the `table` source; T1 cells; trait art; `applyGeneratedOrganisation`; tooltips; axis-order fix. Marker `monsters/beastman-organisation` | no (builder controls) | S1, S3, S4 |
| S4b | 3b | topic | implementer | **Released** on the go-ahead on canvases 2 to 5. The recipe editor (the Judge tool), built from canvas 3; marker `monsters/beastman-recipe` | yes | S4 |
| S6a | 2 | topic/beastman-gear | implementer | Roll gates and `labelOf` | no | S5 |
| S6b | 2 | gear | implementer | Against-surprise part, `acMath` waiver, per-die stage, delayed damage | no | S5 |
| S7 | 2 | gear | architect: crosses lib, magic and equipment | Ruling on the range reader and the item carrier | — | S6a |
| S8 | 2 | gear | implementer | E3, E4, E9, T10. Marker `lib/aura-bearer`. Split by S7 into S8a (no UI) and S8b. **S8b released without T10** on the go-ahead on canvases 2 to 5, built from canvas 4; T10 waits for `architect` (S7's addendum A5) | yes, S8b | S7; S8b needs S8a |
| S9a | 2 | gear | implementer | **Released** on the same go-ahead. E2, built from canvas 4 | yes | S8a |
| S9b | 2 | gear | implementer | E5, E8. Split by S7 into S9b-1 (no UI) and S9b-2. **S9b-2 released** on the same go-ahead, built from canvas 4, board 4d | yes, S9b-2 | S6b, S6c; S9b-2 needs S8a |
| S9c | 2 | gear | implementer | E1, E6, E7 (E7 applies the figures read today) | no | S6b |
| S10a | 3 | topic | implementer | **Landed `97075983`..`2201349b` with S10b and S10c, walked** ("Phase 3", Results). Lib groups: a group inside a group (`unit.parentGroupUuid`, its cycle guard, one walker); a group's count read live with its nested groups, an emptied group counting none (T-0732, T-0733); deploy, recall and placing walk nested groups; `stack.gen = {part, cite}` with the count's tooltip and a note in place of the per-monster Roll; a whispered warning when a stack with no base actor is sent to the map; the labelled stack, the service contract, and `fixedHp` for a stack whose part prints hit points. A unit's leader is the shipped `unit.officerUuid`, and no field is added for it. Accepted when the unit suites cover nesting, the guard and the counts, and a live walk shows an outer token deploying and recalling every nested body and an emptied group reading no bodies on its place and its faction | no | — |
| S10b | 3 | topic | implementer | **Landed `97075983`..`2201349b`, walked.** The chart: `unitField` and `units` on factions and on groups, `org-tree-logic.mjs`, `orgHostOf`, the two view models, `org.mjs` (send out, recall, join, leave, add), the morale reader that walks ancestors' officers, the affiliation readers, `docs/lib/ORGANISATION.md`. Accepted when the tree and write-plan suites pass and a walk through the API adds a row on each kind of host, joins and leaves, sends out and recalls, and shows a chieftain's morale part reaching a gang and gone when the chieftain falls | no | S10a |
| S10c | 3 | topic | implementer | **Landed `97075983`..`2201349b`, walked.** Henchmen's `serviceNodes(employer)`. Accepted when its nodes for an employer with henchmen and a hired unit match the cards the Followers tab shows | no | S10b |
| S10d | 3 | topic | implementer | **Landed `d829908f`..`e96833b1` with S11 and S11b, walked.** A group's bodies joining a combat are grouped by the system's own tracker call; a gang already in that combat is absorbed; the lib DECISIONS entry. Nothing is written beside the system's feature. Accepted on a live walk: a warband's token puts every body in, each gang rolls once, and a gang already in the fight is one of its groups. The walk's first observation is whether a group rolls again each round | no | S10a, S10b |
| S11 | 3 | topic | implementer | **Landed `d829908f`..`e96833b1`, walked through S11b.** `encounter-recipe.mjs` and `organisation-logic.mjs`; the Roll (one level, or all below), Add and Edit plans in `lib/org-write-logic.mjs`; the Roll takes lib's shipped `context` and `state`, and nothing is named a lair; section 4, answer 6. Offline, mutation-checked | no | S5, S10a to S10c |
| S11b | 3 | topic | implementer | **Landed `d829908f`..`e96833b1`, walked.** The provider, shared prototypes, library stacks for other creatures, leaders made as actors and named as officers, the Judges' card for each Roll (board 1e), Delete, the pot hand-off. Walked through the API. Marker `monsters/beastman-village` | yes, its card | S11 |
| S11c | 3 | topic | implementer | **Landed `a7eabfbb`..`bd069195`, walked.** Join, leave and make-its-own gestures (board 1m) | yes | S11b |
| S12 | 3b | topic | implementer, then a live walk | **Released.** The tree and the Locations rows on the faction sheet and the root group's sheet; Roll, Add and Edit; nested rows; the p. 56 plate read by a register row of its own, as the generator's picture. Marker `lib/beastman-warband` | yes | S11b |
| S12b | 3b | topic | implementer, then a live walk | **Released.** The Followers tab's views over `serviceNodes` (board 1l) | yes | S10c, S12 |
| S13 | 4 | topic | implementer | Kit bundles minted; Kit option `ref` | no | S5 |
| S14 | 4 | topic | implementer, then a live walk | **Released** on the go-ahead on canvases 2 to 5. Three scopes, random kit, what a kit suits, built from canvas 2. Marker `monsters/beastman-kits` | yes | S13, S12 |

Phases 1, 3 and 4 run in order on the one worktree of
`topic/beastman-organisation`. Phase 2 opens `topic/beastman-gear` after S5
lands and may run beside phase 3: it writes lib's roll, defence and effect
files, phase 3 the group's.

**The design session** draws, before phases 2 to 4 build them: the group's
Generate dialog and unit tree (S12), the kit scopes and the custom-kit fieldset
(S14), the recipe editor (S4b), the activated-item and in-range surfaces (S8,
S9a). The owner's feedback on each is that slice's go-ahead
(`.claude/rules/ui-layout.md`, "Design before build").

### Start prompt, phase 1

Section 4 is answered, so phase 1 may start. It builds no new window and does
not wait for the design session.

> Read `docs/monsters/wip/20261124-beastman-organisation-plan.md` whole, then
> `.claude/rules/ip-doctrine.md` and `docs/monsters/MODEL.md` ("Family
> templates: the Role axis", "The Kit axis"). Open `topic/beastman-organisation`
> with `acks-branch` and build slices S1 to S5 there, one implementer per
> slice, each brief quoting the owner's three sentences. The book is
> `C:\Proj\acks-reference\Snips\MM_Beastmen.pdf` (LOCAL-ONLY). Land after S5,
> walk the family on `main` on seat lane B (a peer may hold lane A; no world
> shutdown without asking): repair the family in place, then for every breed
> generate each troop role and each trait and compare the figures with the
> pages. Append results here, correct the phase 2 and 3 prompts, and report.

## 4. The owner's answers, 2026-11-24

Each was put as an assumed answer and amended by the owner the same day. The
owner's words are quoted whole; "Read as" is the planning session's reading,
and a brief quotes the words, not the reading.

1. **Two sources (2e).** Assumed: both offered, the breed page the default.
   Owner: "Breed is default, Table 54 shows leaders who are both better
   equipped and tougher (higher HD)". Read as: the default stands, and the
   table is no competing printing of the same leaders. Its leaders are a
   better-equipped, tougher grade, so where the two differ the difference is
   the table's point. The `table` option of Leader figures is that grade.
2. **Real items (2c).** Assumed: kits give weapon items, the optional
   equipment is real items, armour stays a stat cell. Owner: "Humanoids,
   including beastmen, should have an (optional, not used for basic entries,
   used for advanced beastmen rules) equipment inventory. A kit can ALSO
   include stat bumps or abilities". Read as: the inventory belongs to
   humanoid monsters as a kind, not to this family; it is opt-in, a basic
   entry stays stat-only as it imports today, and the advanced beastman rules
   turn it on; a kit carries items and may also carry stat changes and
   abilities. Not ruled: whether armour is an inventory item. The reading the
   design session draws is an armour item in the inventory with its armour
   class delivered by the kit's stat change, so nothing counts twice.
3. **Pictures (2f).** Assumed: the plate on the template, the heads on their
   traits. Owner: "Use the template picture for the template, use the
   specifics for each where available. Use the art splash (pg 56) for the
   warband generator". Read as: each breed and each trait shows its own
   picture where the section prints one, and the p. 56 plate is the warband
   generator's. Settled the same day in the phase 1 session, which asked
   "should the p. 56 plate be the template's picture, with each of the five
   heads placed on its trait?" and "should a repair in place keep replacing
   the template's picture only when that picture is one of the variants'
   portraits?". Owner: "3) no, see previous answer" and "4) yes, template
   should show a unique template image or none at all". Read as: the plate
   comes off the template; a template shows a picture that is its own or
   none, so no variant's portrait stands in on any family's template. Still a
   reading: that this family's own picture is the overview page's strip
   rather than none, and that "yes" to the second question sits beside
   answer 5's "always reset" for the library's copy (a hand-set picture there
   is written over).
4. **Starting now.** Assumed: the 2026-11-17 "start nothing new" cap is lifted
   by this request. Owner: "work pause lifted in full".
5. **A repair and a held picture.** Assumed: a repair replaces a family
   template's picture only where it is one of the variants' portraits. Owner:
   "Unclear, repairs always reset the compendium copies, may offer to fix
   existing entries if a simple fix, must offer keeping a copy/as is for
   modified actors". Read as three rules. A library (compendium) copy is
   always written to what the import makes, its picture included. An entry
   outside the library may be offered the fix where the fix is simple. A
   modified actor is always offered the choice to keep a copy or stay as it
   is. The first is applied to the family template's picture (Results); the
   rule as a whole is wider than this plan and is registered as T-0712.
6. **References to other creatures.** Not asked; the owner, after phase 1's
   first walk stage: "Make sure to include the outside references such as to
   ogres and wargs." Read as: wherever the section names a creature that is
   not a beastman (a village's guard beasts, a chieftain's guard, a mount, the
   beasts a trait adds), the capture holds a reference to that creature's own
   library entry, and a generated warband or village includes it as that
   creature, with its own figures and picture. Example: a village whose page
   gives it guard beasts generates a stack built from that beast's own entry,
   not a stack that carries only the beast's printed word. Where it stands:
   S4 writes such a part with `source.name`, the word as the page prints it,
   and leaves `source.uuid` empty, so no part yet points at an entry. A
   printed word is matched to an entry at import, by folding both, so no
   creature's name is written in source; a word that matches no entry is a
   finding to list, and the labelled stack is what is left for it alone.

## 5. Risks

- `carryMergedVariants` and the repair branch force Kit to be the last axis
  (the `kitAt` splice). Troop comes before Kit, trait and gear after it, and
  each needs a union like `unionKitAxis`.
- The `monsters/family-roles` steps and `tools/live/importer-book-actors.mjs`
  read the template's axes; whether they tolerate new ones is unread.
- `importer/kit-presets.mjs` `TROOP_LABELS` and the `beastmanTroops` rows ship
  troop labels (ROADMAP's OL-2). The new tables do not copy that.
- `generateFromTemplate` makes one world actor per prototype; a village leaves
  about twenty in Generated, to be removed with the group.
- `chooseAxes` is shared by summons and the cast dialog: S1 stays opt-in.
- Hot shared files: `lang/en.json`, `register/mm/p25-p348.json`,
  `importer/table-recipes.mjs`.

## Results

The per-phase results were cut on 2026-11-28 and are in git history at 53dff726.

### Carried from the results

Not built:

- **S13 and S14 (kits), and phase 4's start prompt.** The owner's "Go ahead" on canvas 2
  released S14 after S13 and S12; its approved answers are kept below. Open for S14:
  whether a kit dropped on a group reaches its nested groups.
- **The template sheet draws no picture.** Phase 0 found the family template's image
  shows only as the compendium thumbnail. Canvas 5 (Version 9,
  https://claude.ai/artifact/PxYv6twWXeHwarsiXU8Vkh) was approved with the actor's image
  at the head of the sheet, a click opening core's `editImage` and the large view being
  `ActorSheetV2`'s header control. `scripts/lib/apps/template-sheet.mjs` declares one
  body part and `templates/lib/template-sheet.hbs` holds no image element on
  2026-11-28 (read, not walked), so this looks unbuilt.

Found and not fixed, no ledger id in the cut text:

- `chartContext`'s Out at (`scripts/lib/org-chart-ui.mjs`) reads `org.rostersHolding`,
  which ignores a roster row's `hidden` mark, so a non-Judge can read where a hidden
  group stands (still so on 2026-11-28). `org.recallHolder` takes a follower off a
  roster row a non-Judge cannot see. With hired units and no hirelings, the Followers
  tab's Cards view shows its empty hint under the switch.
- A generated rank-and-file creature carries only the "By weapon" marker, so a walk of
  an attack, E7 or E8 gives the creature a weapon first.
- In the first village walk one of 14 groups named no officer; which was not read.
- At the phase 2 close R2's surprise part was written ungated, where section 3's
  acceptance reads it under the gate; S6c's row gates it and the result was not re-read.

Built on session readings the owner has not confirmed: S12 (e), a gang under a faction's
chart shows the Faction line with Leave; S12b (a), (b), (d), the pen on a service card is
Open, a lord's cards wear no role frame, and the root's "henchmen" count is every lone
direct follower, mercenaries and specialists included.

Owner words that rule something and are in no DECISIONS file (the shapes built on them
are in `docs/lib/ORGANISATION.md` and `docs/lib/API.md`):

- "Faction card is affiliation, group card is who's where." "Both are nestable". "And
  containers that share references". "A faction can be at multiple places, a place can
  contain multiple factions."
- "(Faction > Army > not yet mentioned extension) Village > Warband > Gang >
  Individual": four rungs are this plan's; the three in brackets sit above a village and
  are not this plan's to build.
- "The Roll at Random and Design by selection are tools for the tab. The tabs are
  different ways to view the data (org chart, locations, etc". "It's okay. I'd rather
  have tabs with horizontal spread and rows than columns of vertical spread." The Org
  chart tab is the tree ("Tree, as 1f"); Locations keeping rows is the design
  session's reading. The chart expands into leader cards with their gangs, with
  "collapse and expand options including all at once", and a full village includes
  noncombatants, prisoners and pets.
- "PS this should overlap with followers. Follow project rules to merge the code
  instead of parallel."
- A unit's leader is an actor of its own, "no, RHIP"; "Group initiative is a foundry
  feature", so lib calls the system's tracker control.
- "There's only one head available per breed so will need to use borders/icons for
  role/upgrades": a role frame and an upgrade badge on the breed's one portrait.
- "Seriously, most of these questions reveal a lack of investigating foundry and RAW
  before designing."

Not checked at the time of the cut, recorded nowhere else:

- Phases 0 and 1: a fresh import of any family, into an empty world or with one table
  missing; a family template held outside the library; a failed picture read keeping
  the held picture; the strip as a list thumbnail; the second family's axes hashing
  differently after its first repair (not diffed); the creature's notes naming each
  conditional row and E with its page; the sheet at a raised type size or narrow
  width; a leader rank whose two sources differ in armour class under a Kit.
- Phase 2: R2's part on the Surprise Matrix; T7; the influence morale page's UI; the
  Ruledata Browser's UI writing an override; a printed word overridden to one no entry
  answers; T-0725 through a scene's deletion, on an unlinked token's actor and the
  notification's text; the upgrading notes' path (Reimport One Shelf).
- Phase 3: a page reload before `gen` is read back; any tooltip on the card or the
  Faction line; the card at a raised type size; whether a lone counted unit is lowered;
  the tracker's group mark; whether core deletes a body's combatant with its token; an
  edited prototype under a deployed body's delta; whether every imported leader morale
  figure fits the bonus field's range (T-0776 holds the negative case only).
- Phase 3b: `recipe-editor.mjs` was checked only by `node --check` at its landing;
  S12b's real render, the tree's sideways scroll in the Followers tab body, the Send
  out dialog and a Player seat's presses were left to a walk whose run is not recorded
  here.
- Hand-over, 2026-11-25: the battle-map recipe's Ruledata Browser step, chip click,
  reset arrow and two-scene comparison, and the time-unit recipe's drag step.

### Canvas 2 (S14), approved 2026-11-24

**Canvas 2 (S14)**, https://claude.ai/artifact/UaXrrRsaJwLm9GXEwBuLzY,
Version 7.

1. A random kit is drawn at the scope the Judge chose: the group, a stack
   or one body. No stack is split: a body's own kit is a record on its
   stack ("A stack stays one row", lib DECISIONS 2026-10-31, archived).
2. What a kit suits is a group on the system's bundle item sheet, added by
   the `renderApplicationV2` injection that
   `scripts/monsters/item-annotations.mjs` already makes into an item
   sheet's Details tab. No window of its own.
3. A kit that does not suit a stack may be given, and the row is marked
   (the owner, 2026-11-14: "players get blocks, judges get warnings").
4. One Kits window with two tools, and no tabs. The owner, of the chart:
   "The Roll at Random and Design by selection are tools for the tab."
5. An armour item is listed and the kit's stat change carries the armour
   class. The system's `computeAC()` returns early for an actor that is not
   a character, and the module's own Inventory tab says so in
   `ACKS-MONSTERS.hint.inventory`.
6. Nothing turns an inventory on. Both monster sheets already list a
   monster's items with their own Add controls: the system's
   `attributes-monster.hbs` and the module's
   `templates/monsters/tab-inventory.hbs`. This is a reading of the owner's
   "optional, not used for basic entries": optional means empty until
   something is given, and no switch hides the tab. Example: a basic entry
   shows an empty Inventory tab, and giving it Kit B lists three items.

The boards' "pinned" kits are gone with re-roll; a kit given by hand is
left alone by a later roll through one tick box. `docs/monsters/DECISIONS.md`
(2026-11-24, equipment rows) leaves armour as an ability rider until S14 moves
the spec.
