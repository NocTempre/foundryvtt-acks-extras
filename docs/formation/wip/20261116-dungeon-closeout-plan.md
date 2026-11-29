# Dungeon close-out: the open work

Opened 2026-11-16. Cut 2026-11-29 to what is not built, after an audit against
the code found the rest built, dropped, or superseded by its own DECISIONS
entry. The owner's words that opened this work are in
`docs/formation/DECISIONS.md`, "2026-11-29 — The owner's words the dungeon plan
held". Built rows left this file; git history holds them.

Each slice is built on a topic branch named when it starts
(`.claude/rules/shared-tree.md`), walked on `main` after it lands, and reported
built only after that walk. `implementer` builds each slice; a slice that turns
up a design question goes to `architect` (`CLAUDE.md`, "Sizing the task"). A
runtime slice carries its `changelog.d/` fragment and its lang keys
(`.claude/rules/docs-doctrine.md`).

This file is deleted when the last open piece lands: its rulings move into
DECISIONS and its unbuilt rows into ROADMAP.

## 1. The rope work

Slices S21 to S23 build the rope half of the crossing. They share
`crossing-logic.mjs` and `crossing.mjs` and run one after another.

| Id | Scope | Closes | Blocked on |
|---|---|---|---|
| S21 | The grappling hook; its throw goes to the Judges alone, with no notice. | B4, §6.7 | nothing |
| S22 | Rigging and the traverse's load; the crawl's rigger. | B5, A4, §6.8 | nothing |
| S23 | Belaying and the rope-length fall. | B3, B12, §6.9 | nothing |

The findings they close, as the audit wrote them (RR ch. 6 unless said):

| Id | What | Needs first |
|---|---|---|
| A4 | One `assisted` flag stands for three printed routes up a sheer face, and is wrong both ways: a supervising mountaineer does not make the face an easy one, and assistance is ignored for the rappel, the narrow ledge and the crawl, where the page lets it change who may try. | `obstacles.mjs` `obstaclePlan` and the file header | structural inputs: rope fixed; the assisting mountaineer (throw, Climbing, kit); the crawl's rigger; the member's gear; OQ4 |
| B3, B12 | Belaying: the belayer's throw, the climber's weight against it, three outcomes, the cascade, the rope's length. | a recipe row |
| B4 | The grappling hook: an attack throw against a Judge-set counterweight, range bands, the secret throw, the botch that holds until the first failed climb on it. | a recipe row |
| B5 | Rigging: rounds to secure a rappel rope, to secure and tighten a traverse, the far-side hook, the load per rope. | a recipe row |

Imports they need, in order. Names of figures only. Each lands with its
Judge-editable override and its blank-with-citation degradation
(`acks-printed-value`):

7. `grappleRangePenalties`, `grappleCounterweightAc` (Climbing, RR p. 268).
8. `rappelSecureRounds`, `traverseSecureRounds`, `traverseTightenRounds`,
   `traverseLoadPerRope` (RR p. 269).
9. `belayTarget`, `belayDangerMargin` (Belaying, RR p. 270).

## 2. Mapping's secret throw

| # | Row | Kind and tree | Size | Blocked on | Walk |
|---|---|---|---|---|---|
| 7 | ROADMAP §1: Mapping's secret throw. `def.prof.mapping` carries no `rolls` spec, so a `kw:mapping` check would resolve no target; the importer half comes first (RR ch. 3, Mapping), then a Judge-only `PARTY_CHECKS` entry for mappers who can work (`mappersOf`). | new surface, topic | M | nothing | "The mapper", "The audit roll", a new step |

## 3. The crossing the rope slices build on

The crossing is a section, "The crossing", on the party sheet's Dungeon tab:
`templates/formation/formation-crossing.hbs`, included from
`formation-tab-dungeon.hbs`, its view from `buildCrossingView` (`crossing.mjs`).
The logic is `crossing-logic.mjs` (`memberRow`, `stepMember`,
`fallFromClimb`), which imports nothing from Foundry. It reuses `obstaclePlan`,
`readThrow`, `obstacleOutcome` (`obstacles.mjs`), `resolveCheck`, `landingSave`,
`landingFailure` and `fallFigures`.

**State.**

| Datum | Where | Writer |
|---|---|---|
| setup: id, kind, obstacle, length, depth, rope, Judge modifier, gap, run-up, precarious, charging | the party actor's `flags["acks-extras"].crossing` | the GM, whole; End unsets it |
| per member: covered, throws, state (climbing, across, fell, stalled), last | `crossing.members.<actorId>` | the executing GM client, one dotted-path update per member |

Per-member writes because `handlePartyRequest` awaits with no queue: two
relayed throws can interleave, and a whole-flag write would drop a step whose
card still stands. Guards: an in-flight set keyed by crossing and member, and a
crossing-id check before each write. A member removed mid-crossing is ignored
and dropped at the next write. The crossing does not close on a move.

**Seats.** The Judge sees the section in Dungeon mode; a player sees it while a
crossing is open. Who may press Begin, End and the setup fields, and who may
throw, is ruled in DECISIONS 2026-11-25, "The crossing, a member's landing and
the Trapbreaking modifier follow ownership". A refusal the grid makes (a
proficiency not held, an impossible jump) is warned to a Judge and blocks a
player. An absence refusal (a figure not imported) refuses every seat, the
Judge included (DECISIONS 2026-11-11, the import entry).

**Inputs the rope slices read.**

| Input | Source | With nothing imported |
|---|---|---|
| rope fixed | Judge checkbox, in place of `assisted` (S6 renames the published name) | off |
| traverse depth | Judge field | the fall distance reads unknown |
| holds Climbing | `hasCapability(actor, "kw:climbing")` or the name | |
| the member's figure | `resolveCheck(actor, climbCfg)`, a cfg local to the crossing (`capability`, `rollKey`, `advKey` all the climb's) | a blank target, its tooltip the page reference |
| Judge modifier | Judge field, typed by the party's owners (DECISIONS 2026-11-25) | zero |
| conditions | inside `resolveCheck` | |
| outcome on a miss | `obstacleOutcome` | the miss ends the attempt |

Mountaineering is not read yet: a holder of it alone is treated by the grid's
column and the Judge may proceed. It waits on OQ4 and on the kit and cap that
A4 names.

## 4. Owner questions

**OQ6, the archived entries that state figures.** The 2026-08-15 and 2026-08-19
entries in `docs/formation/DECISIONS-through-v11.14.5.md` state printed figures
in a tracked, frozen file. (a) Leave them. (b) Amend the frozen archive. (c) Run
the leak procedure. S27 waits on this answer: the answer carried out, closing C9
(the `jumping.mjs` `landingSave` docstring examples and the `obstacles.mjs`
header's assistance sentence, both prose close to the page).

**BQ2, the detach leash.** `deployment.mjs` lets a detached member range ahead of
the party to a limit no printed rule supplies (ROADMAP §6a, the leash row). (a)
Keep it as a clock guard. (b) Remove it as a house limit. (c) Keep it behind a
Judge switch.

## 5. Symbols the slices use

`crossing-logic.mjs`: `memberRow`, `stepMember`, `fallFromClimb`.
`crossing.mjs`: `readCrossing`, `buildCrossingView`.
`obstacles.mjs`: `obstaclePlan`, `readThrow`, `obstacleOutcome`.
Verify each name in source before a slice relies on it; the crossing's write
helpers are not exported under the names this design used.
