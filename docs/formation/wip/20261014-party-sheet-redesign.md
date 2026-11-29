# The party sheet, redesigned: the open pieces (wip)

The owner's 2026-10-14 feedback on the shipped party sheet, answered in
round one (`docs/formation/DECISIONS.md`). Cut 2026-11-29 to the pieces the
audit found not built. Built phases, built rows and dropped items left this
file; git history holds them. Each piece below is design text: nothing in it is
in effect until its slice lands, and each landing moves its rulings into
`docs/formation/DECISIONS.md` and its unbuilt rows into `ROADMAP.md`.

The visual specification is a Design canvas, five boards:
<https://claude.ai/artifact/1sc1xbNjjwG4DZ8fks5Hzx> (private until shared). Every
figure on it is a fixture.

## 1. Tones and tabs

Six tones, one meaning each: burgundy fill is the active choice or a Judge's
declaration; rose keyline is a thing to press; gold is a choice waiting or a
fact the clock supplied; red tint is harm or shortfall; dashed is stock and
placeholders; neutral is a reading. Colours are `vendor/acks-design` tokens.

The journey's tabs are Wilderness, Train (the Order tab in journey mode), the
Sightings feed, the Camp tab, and the Judge tab. The Judge tab is rendered on a
GM seat only; a player's parts list never carries it.

## 2. The night: one row a head (4e)

Camp time is built (DECISIONS 2026-11-28, "The camp night"): a member is
`camped`, Make camp sleeps the party, End day is the night, Break camp closes
nothing. Open here: the night's answers per head, shown as rows.

- **The row.** After the Order tab's role chips (`formation-tab-order.hbs`,
  `toggleRole`): at the fire, wet, in armour, and willing to steal as toggle
  cells; hours in the open as a stepper; and what the head owes at dawn as the
  row's last cell (red a shortfall, gold a throw owed, green rests). Gold on a
  cell says the kit answered it.
- **Party-wide answers.** Water at hand and the fire are the hex's and the
  kit's answers, shown once above the grid with the traps stepper and two group
  actions (everyone at the fire, nobody in armour).
- **Work the country** as rows (forage, hunt, search), with the throw state and
  the result.
- **Store.** The toggles and hours move from the party-wide camp record to
  `travel.camp.heads[memberId]`; water, fire and traps stay on `travel.camp`.
  The toll reads the member's row. Which answers stay party-wide is this
  design's split, to be confirmed against the toll's code when the slice starts.

## 3. The Camp tab (4e)

The Camp tab is the surface of a state (encamped), not a calculator. It appears
in the tab row while camp time is on, through `_configureRenderParts`, the
dynamic-tab shape the character sheet uses for Magic and Trade. It holds the
night's rows (section 2), the mouths and supplies as two bars (rations against
mouths and days; water at hand or a throw). It shares `formation-tab-camp.hbs`
and the part list with the day boxes (section 8), so the two are serial.

## 4. Found points, for players (4b)

The Judge's half of points of interest is the section under the Country. The
player's half is open: a player's sheet does not show the points their
formation has found in its hex.

- Players see the points their formation has found (`found[formationId]`):
  name, kind, when and how.
- **Open** (the place actor, where one exists) and **Walk there**
  (`travelToPlace`, the turns the walk costs).
- Under them, **Search an hour** (`runSearchHour`, the quick tool's action) and
  **Survey** (`surveyHex`, when the order holds Land Surveying).
- The search gesture asks which point only when several unfound points exist.

## 5. A player's own group (4f, the owner's needs of 2026-10-31)

"Players grouping their entourage and importantly letting them manage who is in
that subgroup for this delve." A player brings their own actors in and out of
the party (DECISIONS 2026-11-01). What is open:

- **A group a player makes and fills.** An entourage is one player's: they name
  it and choose its members from the actors they own, with no Judge in the
  loop. The relays for a ride and for membership are the route; the test stays
  ownership of the actor.
- **It reaches the delve.** The delve's Order tab needs the same groups, or a
  surface shared by both modes.
- **Who is in it for this delve.** A group's store may need to be scoped to one
  expedition rather than standing. Ruled before this slice starts (section 11).

## 6. Train groups and standing tags (4f)

The groups are the party's own. Players name them, add them, and order them
front to rear. The store is `travel.train.groups[]` (`{id, name, members[]}`);
the engine reads position only, never a name: the first group is the front, the
last the rear. The four groups on the canvas (vanguard, main body, wagon train,
rear guard) are one party's example, offered as the defaults a new party may
rename or delete.

A group's kind is read, never set. The first group is the front and its heads
carry the scout role; the last is the rear and its heads the rear-guard role; a
group whose member's root carrier is a vehicle is a wagon group; one whose
members lead animals is a stock group. The head shows the name, the position
word and what it holds, and a **×** that removes the group, its cards falling to
the group before it. A long group scrolls inside its column, with the head and
the drop zone pinned.

A drag between groups writes the group; into the front or rear group it also
writes the scout or rear-guard role, and onto a carrier it calls
`attach`/`detach`. A drop on a vehicle goes through the vehicles drop dialog.

Standing tags are read, never typed, from core's `system.retainer.{enabled,
category}`: PC, henchman, mercenary, specialist (core's `hireling_categories`),
and stock (dashed). Frontage is not a Train control: the Train's width is its
groups.

## 7. Sightings: the journey's results, kept (4g, with the measure override 4i)

**What is an entry.** Every card the journey posts: an encounter throw (quiet or
not), a search hour, a forage or hunt day, a rest, a hex survey, a hex entered,
a navigation event (lost, found, re-anchored), the weather toll and the night.
The tab keeps them so they are not lost in chat; the card stays the record and
the entry points at it.

**Store.** `travel.sightings`, capped like `travel.log`, newest first:
`{ kind, when, hex, messageId, summary, visible }`. The encounter entry also
carries `{ feet, partySees, monstersSee, creatureUuid, heads, outcome }`. Its
flag is built: `flags["acks-extras"].encounter` on the card (`encounter-card.mjs`).

**Who sees what.** An entry has the visibility its card had. A whispered card is
a Judge-only entry with **Reveal to the party**, which posts the public version
with "what was seen" as a line the Judge words (default: a neutral count).
**Passed unseen** closes an encounter without a reveal. The Judge sets an
encounter's outcome from tiles: evaded, parleyed, fought, passed unseen.
Reactions stay with the influence tools.

**The tab.** Filter chips by kind (all, encounters, hours spent, navigation,
supplies). Each entry carries its glyph, day and hour, hex, the summary line,
its chips, and **Judge's card** to open the message. The Wilderness tab's
reading carries the count.

**The measure override (4i).** The Judge's hand on the Judge tab: measure mode
(`measure-fuzz.mjs`: off, fuzzy, unknown). Where an override bites, the reading
wears a burgundy chip with a clear. This lands with the feed.

## 8. Day boxes and Confirm (4d)

- **Layout.** A segmented choice of three tiles (March, Forced march, Camp day),
  then the four slot boxes (`ANCILLARY_SLOTS`), the hours bar under them (dawn to
  dusk, the clock's mark on it), and the confirm.
- **Picking.** A box is selected, then an activity from the row of glyphs
  (`ANCILLARY_ACTIVITIES`: travel, hunt, forage, search, rest, other). A done box
  (`day.done`) is shaded and shows what it held. The kind never adds or removes a
  box; it says what the day does around them. A hunt, forage or search box carries
  a resolve action that replaces the Work the country and Search an hour buttons
  for that box.
- **Who selects.** Any member-owner, through the `partyForm` relay
  (`party-form.mjs`; the day board's slots, kind, hour, declared, traps and
  no-sleep are in its allow-list), and the Judge.
- **Who confirms.** Any one member-owner, or the Judge. **Confirm the day** sets
  `day.declared`, posts the plan to chat naming who pressed it, and locks the
  boxes. A later change by anyone clears the declaration and the next confirm
  re-posts it. No Ready marks.
- **Never a drag gate.** The Judge drives the token whatever the plan says; the
  plan is what the party meant, not a lock on the map.
- **The dusk offer** (`offerDayEnd`) keeps its trigger; its answers are Make camp,
  Push on (forced), and Not yet.

## 9. Build order

The open pieces, in this order. Each carries its Judge tools and its walk on
`main` (`.claude/rules/shared-tree.md`); a feature is reported built only after
its walk.

1. **The night's rows** (section 2).
2. **The Camp tab** (section 3). Shares `formation-tab-camp.hbs` and the part list
   with 6; serial with 1 and 6.
3. **Found points for players** (section 4).
4. **A player's own group** (section 5).
5. **The Sightings feed, with the measure override** (section 7).
6. **Day boxes and Confirm** (section 8). Shares files with 2; serial with it.
7. **Train groups and standing tags** (section 6).

Pieces 1, 2 and 6 share files and run one after another. Piece 7 is the
journey's Order tab; the delve's Order tab gets the same groups with piece 4. Files by piece: `formation-view.mjs`, `formation-tab-order.hbs`,
`formation-tab-camp.hbs`, `party-actor.mjs` (parts), `formation-actions.mjs`,
`player-requests.mjs` (`partyForm`), `styles/formation.css`, `lang/en.json`.

## 10. Rulings the open pieces supersede

Recorded when each lands; none is in effect yet.

- 2026-10-09, "A drag on a journey spends miles…": its clause collapsing the
  declarations under the strip, and "never a picker, the day board" for players,
  are superseded in part by the day boxes (section 8).
- 2026-10-09, "The insert pages' rules ship with the major": it rejected a
  separate wilderness tab. The Camp tab is the surface of a state (section 3).
- 2026-10-09, "A search reads the stock…": the two standing selects move into the
  search gesture (section 4).

## 11. Open points the design does not settle

- **Visibility of a feed entry.** It follows its card (public or whispered). If
  every result should be public to the party, the reveal step goes and the cards'
  whisper changes with it. One ruling, taken before the feed (section 7).
- **The feed's retention**: per journey or per party, and how many entries.
- **Which night answers stay party-wide** (section 2).
- **Whether a group stands from delve to delve**, or is made for one, and how a
  player leaves someone out for this delve without undoing it. Ruled before
  section 5.
