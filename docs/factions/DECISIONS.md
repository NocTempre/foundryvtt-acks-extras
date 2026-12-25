# Factions — decisions

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-09-17 — [A relation is a stance and a note (2026-09-17)](DECISIONS-through-v11.14.5.md#a-relation-is-a-stance-and-a-note-2026-09-17)
- 2026-09-17 — [A ledger row can be about an organisation (2026-09-17)](DECISIONS-through-v11.14.5.md#a-ledger-row-can-be-about-an-organisation-2026-09-17)
- 2026-09-17 — [A faction holds places; the seat is one of them (2026-09-17)](DECISIONS-through-v11.14.5.md#a-faction-holds-places-the-seat-is-one-of-them-2026-09-17)
- 2026-09-16 — [Standing is a ledger of the Judge's values; RAW has no score (2026-09-16)](DECISIONS-through-v11.14.5.md#standing-is-a-ledger-of-the-judges-values-raw-has-no-score-2026-09-16)
- 2026-09-16 — [A faction is an Actor sub-type (2026-09-16)](DECISIONS-through-v11.14.5.md#a-faction-is-an-actor-sub-type-2026-09-16)
- 2026-09-16 — [The slander row stays with its holder (2026-09-16)](DECISIONS-through-v11.14.5.md#the-slander-row-stays-with-its-holder-2026-09-16)
- 2026-09-16 — [Kind matters once, and it is the Judge's (2026-09-16)](DECISIONS-through-v11.14.5.md#kind-matters-once-and-it-is-the-judges-2026-09-16)
- 2026-09-30 — [The unnamed people are a table, and it is the body's (2026-09-30)](DECISIONS-through-v11.14.5.md#the-unnamed-people-are-a-table-and-it-is-the-bodys-2026-09-30)
- 2026-09-30 — [The parent picker carries its own value (2026-09-30)](DECISIONS-through-v11.14.5.md#the-parent-picker-carries-its-own-value-2026-09-30)
- 2026-11-11 — [A concealed membership is withheld from a player's reaction dialog (2026-11-11)](DECISIONS-through-v11.14.5.md#a-concealed-membership-is-withheld-from-a-players-reaction-dialog-2026-11-11)

## 2026-11-29 — A seat Foundry grants OWNER on a faction curates it; the hidden marks stay the Judge's

**Ruled.** The owner: "follow foundry permissions, don't invent new ones", and "players get blocks, judges get warnings".
The sheet's holdings, relations, strength table and ledger, and the writers behind them (`acksExtras.factions`),
ask Foundry's ownership (`mayCurate`), not the Judge role. Only a Judge sets, clears or reads a hidden mark; a
granted owner's writes go by row against the stored list, so a hidden row is neither deleted nor revealed, and
the hide toggles answer a player with the sheet's `judgeOnly` warning.

**Example.** An owner changes a visible relation's stance and removes a visible holding; the stored hidden relation
and hidden holding come through the write as they were, and a new row the owner adds is never hidden.

**Rejected.** A new "faction curator" permission: Foundry's own grant already says who may write the faction.

## 2026-12-24 — A syndicate works its hijinks from a tab of its own sheet

**Chosen by the session, not ruled by the owner.** The owner asked for the missing procedures to be built and to
work; how is the session's. A syndicate is a faction, so the hideout, the hijinks, the arrests and the change in
management (RR 360-369) are fields of the faction, on a Hijinks tab that a syndicate or a guild always shows and
any other body shows once it holds a hijink.

- **Coin goes through one treasury field**, which stays editable: fees, takings, fines, lawyers, bribes and tribute.
- **A throw may be pressed any day.** The days left undone count against it, as the page has it; nothing is refused.
- **Only the Judge is shown the days needed.** The crew does not know how long the work will take.
- **A die in the caught band catches even one who succeeded**, and one caught takes along all who failed.
- **"Still sought" is worked out** from an earlier hijink the hand is lying low for, unless it is set by hand.
- **Tribute counts members given no hijink this month**, and the unnamed ones by the strength table's levels.
- **A change in management is rolled once for each row of the strength table**, not once for each person in it.
- **With no book imported the fifteen hijinks can still be ordered**, and every figure is typed.

**Rejected.** A sheet or sub-type of its own for a syndicate: the faction already holds its members, seat and
strength. Turning the coin into items on the boss: a boss who is nobody's character has none.

## 2026-12-24 — A senate is an organisation, and votes from a tab of its sheet

**Chosen by the session, not ruled by the owner.** The owner asked for the missing procedures to be built and to
work; how is the session's. A senate is a faction of its own Kind with a Senate tab (RR 355-359), which names the
domain it sits for. The ruler, their morale, proficiencies and alignment are read from that domain.

- **Where neither side holds a majority of the seats, nothing is decided**: the policy is not approved, and acting on it
  puts nothing in dispute. The page (RR 357) names no result; the owner picked "No decision" from a card.
- **The army's loyalty is picked, not measured**: the module does not know which troops stand near the senate.
- **Votes and aims stay with the Judge** until a senator is ticked as shown to players. The card of a vote goes out
  in the chat mode its roller picked, so a Judge who wants the parts kept secret picks a whisper.
- **A ruler who defies the senate is a state a hand sets.** The module cannot see what the ruler does.
- **A bribe stays until it is cleared**: the page gives no term for it.
- **Giving the senate up** sets the morale penalty on the realm's own domain through the month's calamity field,
  and names who is asked for loyalty; the rolls are buttons.

**Rejected.** Votes as rows of the realm's domain: a domain has no members, and the faction already holds people
who may be senators.

## 2026-12-25 — A member row says what the person is there, and an import fills the ties a page states

**Chosen by the session, not ruled by the owner.** He asked for the factions of the settlement book in full.

- **A member has a title and a count**, both typed on the sheet, and an import writes nothing the sheet cannot.
- **A tie the page states without a feeling is neutral**, with the printed sentence as its note. The stance is the
  Judge's to change.
- **A council is a senate** with its seats and camps. Votes and levels the page does not print stay blank.
- **By-hand walks score a build and set no limit** (`tools/e2e/factions/by-hand.mjs`): the owner asked for them "as
  a usability metric".

## 2026-12-25 — A faction opens on its front page and its window wears its color

The owner: "As in instead of the ACK II maroon, the color language switches to the faction", and of the standing rule
that allows it, "Can I add it? YES".

**Chosen by the session, not ruled by the owner.**

- **The front page stands in two columns with its settings on tabs beside it**, Ground and Identity, after the owner on
  another page's drawing: "Too much vertical stacking, not using enough tabs to organize etc".
- **One property carries the color**, `--acks-extras-house`, on the window's root. The design system's own names are
  derived from it in one place, so no part of the sheet knows of it. Colors with a meaning are not touched.
- **The picked color is kept as picked and worn at a depth the paper can carry**: a pale one does not cost the window
  its contrast.
- **An import gives a word, never a value.** The word names one of the module's inks, each held to the distance
  floors. No yellow and no black passes them, so a faction the book paints so stays in the module's color.
- **A faction has aims**: what it wants, when it comes up, the page, and whether players see it. An import fills them
  only when it makes the faction.
- **Emblem is the actor's own picture.** A banner is picked by hand; an import sets none.
- **Magic has a violet of its own**, so a faction's window does not repaint it, and the inks keep their distance from it.
- **Dialogs opened from the sheet keep the module's color.**

## 2026-12-25 — One joining tool for every faction, with its terms as editable rows

**Chosen by the session, not ruled by the owner.** He had asked whether bespoke menus "should probably be generalized",
and approved the drawing of the Dealings page.

- **A way in is a fee, a wait, a throw and what counts toward it.** Three printed cases (a fee alone, a throw against a
  target, a table of outcomes) are one tool with different rows filled. A table wins over a target where both are set.
- **What counts is a list of kinds the module can read** (an ability, a proficiency, a class, the party, a spell level,
  a gift) and one the Judge ticks, for what no sheet holds, such as a reputation.
- **The interview is held on the Joining tab**, not in a window of its own, and set up on a tab beside it. A Judge may hold it early; a player may not.
- **A line that turns people away needs every condition it states**, and one that states none is only read.
- **A fee is not given back** to one turned down, and what a member owes is listed, not charged.
- **Two automations, joining and dealings**, so that a table can move coin by hand and still use the throw. Switched off,
  taking in, turning down and the days left are set by hand.
- **Senate and Hijinks are split into tabs of their own**, after the owner on another page's drawing: "Too much vertical
  stacking, not using enough tabs to organize etc".

**Rejected.** A window per faction, with its own words in code: the words are data on the faction. A `smuggling` mark
on a register row that only the import could set: the service is a line anyone can write.

## 2026-12-25 — Every faction has the pages the gladiator school was drawn with

**Ruled.** The owner approved the drawing and gave every faction the pages in it: "This is ultimately a type of faction
so should borrow and share back more between the two", with "portraits or the outline from the character sheet".

**Chosen by the session.**

- **Where a portrait stands is read, never set.** A syndicate's zones come from its hijinks and arrests, anybody else's
  from their party and their sheet. Held comes before a job, and a job before lying low. There is no field to disagree.
- **A post is a mark on the member's row**, so nobody is listed twice and one person holds one post.
- **A deed is a letter**: V, M, S, C, P, as the school's drawing has them, with a key beneath. No color, no ranking.
- **What a player is not told of is left out whole**: a hidden member's job, deeds, post and wage. A player who pays
  leaves the Judge a row about the rest. A treasury still falls by what was paid, which its owner can read.
- **Wages owed are today's staff at today's wage for every month owed.** A dated wage list would be a second roster; the
  right click changes the months or the sum. The dead and whoever is on the leader's own payroll are not charged.
- **Short of coin, a player is refused and a Judge is warned**, after the owner's "players get blocks, judges get warnings".
- **The treasury stands on Money alone**, for whoever owns the faction. Strength is a tab of its own.
- **Two automations**, the record and the money. Off, both pages are filled by hand.

**Not built.** A stack of several is one portrait: where one of six is caught, the whole portrait stands under Held.
