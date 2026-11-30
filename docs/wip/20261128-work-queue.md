# Work queue (opened 2026-11-28, re-read against the code 2026-11-29)

The owner, 2026-11-28: "Then a fresh work batch can start picking up the
project work from hopefully a cleaner process." 2026-11-29: "orchestrate the
work, adopt abandoned WIP after checking if still relevant".

The ledger (`acks-bug-triage` §2, LOCAL-ONLY) holds no claimable row: its
`deferred` rows are held by the owner or by measurement (below). The work is
this list. Rows that read `fixed-unreleased` wait for a release, which the owner
calls.

The owner, 2026-11-29, ordered it whole: "Build the entire ready to build queue"
and "Build the deferred held by measurement and adventure effort"
(`docs/DECISIONS.md`). Both tables below are ordered.

## What a work session does

- Takes about ten rows here, or the ledger's new ones, and writes its claim on
  the ledger for those that have a row there.
- Builds each with an `implementer` per slice, the owner's words in its brief. A
  check is written in scratch, run and deleted (`CLAUDE.md`, "Sizing the task").
- Looks at the changed surface on a test node: no thrown error, and the
  observable the row names.
- Lands through `acks-commit` or `acks-branch`, then deletes the row here.
- Ends with one report to the owner: rows done with their shas, rows left, and
  what there is to try and where it is. It wakes no session, cuts no release and
  pushes nothing unless the owner says.

## Ready, in order of value against cost

A row marked **board** needs a `/design` board first ("Design before build",
`.claude/rules/ui-layout.md`); the orchestrator approves it. Features take a
topic branch. Rows that share files are serial.

| Row | What | Where |
|---|---|---|
| Henchmen's settlement alignment | Retiring `RARITY_AUTOMATION`'s `settlementAlignment`, and players refused the tampering lift, **board** | `docs/henchmen/ROADMAP.md` |
| Found points for players, **board** | A player sees the points their party found in its hex, with travel-to and Search; an unfound name never enters a player's page | party sheet redesign plan |
| Night rows, then the Camp tab, **board** | One row a head for fire, wet, armour, stealing and hours in the open; the tab while camp stands. Serial with day boxes | same plan |
| Player's own group, **board** | A standing list a player brings in with one press and leaves one actor out of, with no Judge action | same plan |
| Sightings feed and the measure override, **board** | Entries from the cards already posted, with Reveal, outcome tiles, chips and count | same plan |
| Day boxes and Confirm, **board** | After the Camp tab | same plan |
| Train groups, **board** | After the player's own group | same plan |
| "This box is one hex", **board** | Map setup admits a box the hex-shape test leaves out (T-0594's open part) | `calibrate-logic.mjs`, the setup panel |
| Speakers and mounts shown, variant by drop, Monstrous Manual kits | Serial, one topic | `docs/monsters/ROADMAP.md` |
| Domains: a granted owner | `architect` brief first; holdings written by row id first | `domain-sheet.mjs`, `domains.mjs`, the PDF domain page |
| Importer seats, **board** | Diagnostics, then applyStats | `scripts/importer/module.mjs` |
| Group stack's Roll, hand-made switches, trader's markets, weapon Apply, **board** | Read first whether the page names the Judge; Apply is bounded to the card's own figure | `docs/ROADMAP.md` ownership rows |
| Rope work S21, S22, S23, **board** | Grapple, rigging, belaying, with their imports | dungeon close-out plan |
| Scene search and treasure staging by ownership, **board** | `architect` first | their ROADMAPs |
| Item grants, slices 2 to 7 | Serial, one topic; one community book's ten items, so late | `docs/importer/wip/20261029-item-grants-as-effects-design.md` |
| Low | Mount paired at deploy, elite wage, group gear picture, the `game.user.can` sweep | ROADMAPs |

## Ordered 2026-11-29, beside the rows above

| Added row | What is built |
|:--|:--|
| Group generator, **board** | The template makes one individual; the generator's own window and access point |
| T-0593 | A probe of the untried ambiguity test; nothing lands that places fewer boxes right |
| T-0729 | Re-read for a wearer now that worn effects apply |
| Adventure effort | `architect` re-cut of the held tracks against the code, then its slices |
| Solicitation at a month's end, the bold-cell role | Wait on the owner |

## Held

By the owner (2026-11-28): T-0393, T-0278, T-0432, T-0652, T-0286; the tool,
test and document rows, T-0913 with them; the harvest procedure waits for the
monster audit; T-0975 is `wontfix`. T-0594's part that one box
cannot decide is a limit by construction.

Never looked at live: the PDF import's preview counts, a scroll's or wand's
spell row, the offer card, the seal, the sacrifice victim, grog breakage, and
T-0973 read back on an Item.
