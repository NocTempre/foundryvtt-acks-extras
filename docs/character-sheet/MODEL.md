# Character sheet — how it works now

The module's own sheet for `character` actors (`scripts/character-sheet/`),
registered at `ready` as this module's default for the type; whether the
world opens on it is the lib's UI preset (lib MODEL § "The UI preset"), which
ships choosing it. The system's sheet stays registered untouched; Sheet
Config switches an actor back. Why it is shaped
this way is [DECISIONS.md](DECISIONS.md); what is not built is
[ROADMAP.md](ROADMAP.md); the live-test recipe is [TESTING.md](TESTING.md).

## Three layers

`snapshot.mjs` and `tabs/*.mjs` read the actor into plain data through the
feature that owns each fact — the loadout for the hands, the light model for
what is burning, the senses model for what sees in the dark, the class
registry for the XP threshold, the container report for what is inside what.
`view-model.mjs` makes every decision about what the FRAME shows — the XP
bar's gold state, the HP fill, the AC cycle, the grip glyphs, the light
cell's reading, the condition riders, the tab badges, the pin store — on that
data, with no Foundry in reach, and `tools/test-character-sheet.mjs` asserts
it offline. `sheet.mjs` binds the decisions to Foundry: the form, the
actions, the drops, the rail menus, the window chrome.

## The frame

The sheet is drawn on the lib's frame — the band in the header, the rails,
the fold, the pins, the read-only seat and the rail menus are
docs/lib/MODEL.md, "The sheet frame". What the character's band and rails
show is this feature's.

**The band** carries the class glyph (the bound class document's image, else
a mortarboard; a click goes to Class), the level title before the name, the
name field, and the XP bar: burgundy toward the threshold, gold and labelled
*Level up* at it. The threshold is the bound class document's next-level XP,
else the sheet's own `xp.next` field; with neither the bar stays empty. XP is
typed on the Class tab.

**The art row** carries the two rails around the portrait, the prose column
(the biography, enriched; the class and alignment as an overline; alignment,
level, age and — while the system's Heroic Fate setting is on — fate points
as tags) and, for an owner, the sheet-tools rail:
description, portrait, tags, ownership, source (the actor's recorded compendium
source, shown to every owner), Tweaks.

**Left rail**: Influence (the influence feature's roller), then the five
saves as roll cells. A save cell shows its glyph alone; the target is the
tooltip and the Rolls tab. A condition riding on the save (see below) takes
the cell over: the effect's image, its clock, the fill as the time left, the
save's glyph in the corner, a count when several share it. A modifier in
force on the save colours the cell with the signed number.

**Right rail**: the heart with the current total inside and the fill as the
fraction (red at zero, where a click opens the system's Mortal Wounds
window; otherwise a click goes to Stats); the AC figure inside a shield, a
shirt or a dashed box — a click steps shield → without → unarmoured, and the
choice is kept on the actor's sheet flag; the movement mode's glyph and
figure, amber or red when the load slows the character, a click opening a
menu of the six modes; the grip — two hand icons, each open or clenched, on
one haft for a two-handed weapon, the shield hand wearing a shield, the
cleave count beside them while a weapon is held — with a menu to draw,
sheathe or change grip; the light cell answering *what can I see by*
(blinded → a burning source with its reach and burn-down → daylight → a dark
sense → the dark, explicitly 0′), with a menu to light, douse, shutter or
ready a torch; and the party cell, then, for a caster, the cast column beside it.

**The party cell** (`snapshot.mjs` `partyOf`, `view-model.mjs` `partyCell`)
is the character's own party on the scene: the henchmen present as a figure
and each summon present as an asterisk (`1**`), red while any henchman has a
calamity pending on its henchmen record. A summon is a token whose actor
carries `flags["acks-extras"].summonedBy` naming this character. The click
opens a menu (`view-model.mjs` `partyMenuModel`): each member on the scene (a
pick selects its token and pans to it), how many are elsewhere, and for an
owner the roster, then the Followers tab. While the character marches in a
formation whose party token is on the scene the cell is that formation — the
marching-order glyph, the count of its members present — and opens the party
sheet, which is why the management of summons is not in this menu (below).
With no party and no formation it is a dashed pad that still opens the menu,
which is where the roster and the Followers tab are reached. Token creates,
updates and deletes on the scene, the scene change and the formation record
all re-count it.

**The cast column** (`snapshot.mjs` `castOf`, `view-model.mjs` `castRail`) is
a second six-cell column beside the right rail, for a caster: a character
holding a spell item or a caster-side cast record (`spellEffectOf` role
`caster`, an ended one included). Any other character's sheet has no column
(the frame's `cells.cast` is optional, so the monster sheet has none either),
and the column shows on the folded card too. Its top cell is the entry, which
opens the cast menu (`castMenuModel`) for the character's owner and is a pad
with no action for any other seat. The five below are trackers
(`castTrackers`): this character's own caster records that have not ended,
newest first (by the effect's creation time, the later-listed first on a tie),
each wearing the effect's image, filled to what is left of its duration as
the Effects tab draws it (none while it has no set duration) and tooltipped
with the spell's name and the time left; a click goes to the Effects tab. With
more than five casts the fifth cell reads `+n` for the rest and goes to the
same tab; an unfilled cell is an inert pad. The fills run down on the world
clock: `updateWorldTime` re-renders the sheet once the trackers' fills differ
(`castTrackerKey`). The sheet's own effects and spells re-render it through
core, so no hook of theirs is watched.

**The cast menu** holds one row per spell of the character, by spell level
then name. A spell that does not summon casts through the spell's own use,
which counts the casting and shows its card; the system's skip key held on the
row's click skips its dialog. A summoning spell keeps the rule below. The
owner rows follow: each loose cast's *Dismiss*, *Dismiss all summons*,
*Summon…* on a seat Foundry grants token creation, and the *Release* of a
creature bound by hand before binding by hand was retired. An owner with none of these gets one
disabled row.

**Summons go through spells.** Every spell of the character that is a
summoning spell (magic MODEL, "Summon spells") has one row in the cast menu.
While none of
its creatures stand on the scene the row is *Cast <spell>*, which runs the
spell's own cast (`castSummon`): the creature prompt, the clicks, and the cast
spent only once they stand. Once some stand the row is *Dismiss <spell> (n)*,
covering every cast of that spell. Nothing is created from the seat: the GM's
client makes and removes the tokens (lib MODEL, "Summons"). Each summon the
module made carries a record beside `summonedBy` naming its creature, spell
and cast, which is how the menu sorts it: a record naming no summoning
spell the character still has (a bare *Summon…* with no spell picked or with
another spell, or a spell since deleted) is a loose cast with a *Dismiss* of its own, by the name the record
kept. Two dismissals add *Dismiss all summons*. A creature bound by hand has
no record: it is only ever *Release*d, never removed by the menu. Each summon
on the scene is reached by exactly one of the three.

**A summon is an entry, in either state.** `summonsOnScene` lists the character's summons as `{tokenId, held, name, img, record}`: each scene token whose actor names the character, with `held` null, then each summon riding in a party token that stands on that scene (lib's `heldSummonsOf`), with `tokenId` null and `held` naming its party and member for the relay. A deployed party member is a scene token and is listed once. The party cell counts and lists the held ones (their rows have no token to pick), `standingBySpell` groups the entries by spell, and the cast menu's and the Magic tab's *Dismiss* rows carry `entries` and hand them, with the scene, to `promptDismiss`, so a held summon is dismissed from the sheet as a standing one is. A *Release* row is only ever tokens. The party cell's member count (`membersOnScene`) counts a member that has a token of its own actor on the scene or whose deployed token (`deployedSceneId`) stands there, since a summon member's actor id is minted.

**Summon…**, on a seat Foundry grants token creation (`bareSummonAllowed`:
`user.can("TOKEN_CREATE")`, which a GM holds by role and a Player by the
world's grant), opens a prompt over the monster library: the creature, how
many, and optionally the spell to record it against. The creature is read by
the same test every summoning is, so a Player offered the prompt summons only
what that Player observes (lib MODEL, "Summons").

**The Magic tab** (`tabs/magic.mjs`) shows on each summoning spell's row how
many of its creatures stand on the scene the party cell counts on
(`standingBySpell`), the count's tooltip naming the scene (the party where every
one of them is held in a party, `summonRowOf`), and, where some ride stashed in a
party, a second figure counting them with the party's name; each entry
`summonsOnScene` lists carries its `party` (`{id, name}` for a held summon, null
for a scene token), and the figure's tooltip says which party holds them. While some
stand, a *Dismiss* button covers them. A spell of any kind that the caster has
declared in a fight and that still waits for the caster's turn also shows a solid
*Declared* tag and, under its name, the line "Declared in <fight> · waits for
<caster>'s turn" (`declaredRowOf`; the fight names its scene and the round it was
declared in, and a fight with no scene or a record without a round is worded as
such). The tag's tooltip is assembled at render and says the spell was declared in
the fight and is placed (a summoning) or cast (any other spell) on the caster's turn.
A lost declaration shows nothing, and a lapsed one is gone with its records; one
whose fight no longer exists still shows, naming no fight. The row has no
*Withdraw* (magic DECISIONS, 2026-11-25, "No Withdraw"). A cast that runs out on the world clock
posts a whispered card with its own *Dismiss* (magic MODEL, "A cast's end").

Every glyph is a Font Awesome icon the platform ships; the figure-in-glyph
is text overlaid on the icon.

**Daylight or dark** is read off the scene the character's token stands on
(darkness below one half is day), else the viewed scene, else nothing; with
no scene the cell falls through to a sense or the dark.

## Conditions on the rails

`snapshot.mjs` maps every enabled effect on the actor: a status id in
`CONDITION_SAVES` rides on that save; otherwise, for an effect that is a
status or a timer, the origin item's `save` field names the save (free text,
matched by prefix: paralysis, death/poison, blast/breath, implements/wand/
staff, spell/magic). `RAIL_CONDITIONS` sends prone and stunned to the
movement cell, unconscious and dead to HP, blinded to light. Every enabled
change to `system.save.mod` colours all five cells and one to a save's own
value colours that one, read as the shift the changes make to the field's
source value in Foundry's order (the lib's effect-scan replay): a
subtraction reads negative, an override as the difference it makes, a
lowered target as help.

A timer's clock reads in the unit the effect was given — `6r`, `2t`, `10m`,
`2h`, `3d`, `2mo`, `1y` — and what is left is Foundry's prepared
`remaining`: the calendar's count in that unit for a time unit, combat's for
rounds and turns, and outside combat the seconds Foundry restates a combat
unit in, converted back through the world's round or turn length (a world
whose turns take no time leaves the clock at its total), capped at what was
given. Seconds alone climb to minutes, hours or days by the calendar's own
lengths.

## The tabs

Rolls · Abilities · Equipment · Stats · Class · Magic (casters only) ·
Trade (traders only; docs/markets/MODEL.md, "The Trade tab on the character
sheet") · Service (hirelings only) · Followers · Notes · Effects. Followers
and Effects carry a count, and Service carries one while a calamity's throw
is owed; Abilities and Class carry a gold badge for choices waiting; Class
goes gold while the XP bar is full. The chevron before the strip folds the
sheet.

**Rolls** (`rolls.mjs`) lists every throw with its target in three columns:
saves, initiative and the two surprise throws (the last three show the signed
modifier the roll adds, not a target; plus morale and loyalty for a
retainer, and morale for a character no player owns); the two attack boxes, every weapon's modes (from the item sheet's
own roll rows, wielded first and ringed), the unarmed strike when nothing is
held, and the healing rate; the adventuring throws and every other ability's
throws (the abilities feature's roller, one row per throw). The Adventuring
proficiency itself lists no rows: its throws are the adventuring group's. Each
Adventuring row is the better of the stored `system.adventuring` figure and the
held skill's throw for the same activity at the character's level
(`adventuringThrow`, `abilities/adventuring-throw.mjs`): Searching and
Trapbreaking by their methodical throw, Listening by its one throw; Climbing and
Dungeonbashing stay stored. The row's tooltip names the winner, the other
figure and the skill's cited page, and the skill's name shows under the label
when it won. The skill throw a row stands for is left out of *Proficiencies &
powers*, so it lists once; the hasty throw stays. The roll is
`actor.rollAdventuring(key, {target})` with the derived figure before
conditions; the lib wrapper applies the conditions once and keeps secret throws
blind (DECISIONS 2026-11-11). Every
other ability that makes no throw is a row under *Post to chat*, ending in an
eye where a throw ends in a d20; clicking it posts the system's item card
(`item.show()`). The whole row is the button; the pin beside it stars the roll
for the folded card. Row ids are stable (`save:death`, `wpn:<id>:atk:melee`,
`abl:<id>:<key>`, `post:<id>`; a post row is its own kind, so a throw added to
the ability later cannot collide with it), and `rollById` dispatches each to
the path that owns it: the system's actor methods, the item sheet's
`rollById`, the abilities feature's `rollAbility`, the system's item card,
the combat tracker for initiative when the character is a combatant, and a
plain die with the character's own modifier for initiative outside combat
and for surprise; neither asks for a situational modifier, and the row's
modifier is the field edited on Stats. A row passes its click event on, so the system's skip key
skips the roll dialog from this tab as it does elsewhere.

*Proficiencies & powers* also lists the throws a spell grants, one row per
proficiency and throw under the id `grant:<ref>:<key>` (the proficiency's
cookbook id and the throw's key, whoever cast the spell). A record on the
character makes the row **gold** (`grantedThrows`): it rolls, pins, and posts
one line on the party roll card's format. A spell the character can cast on
itself and has not (`availableThrows`, over the castable-spell register in
lib `spell-sources.mjs`) makes it **pale** (`.is-latent`): display only, with
no click, no star and no place among the ids a pin can name; two spells giving
one throw make one row naming both, and a ref and key a gold row holds shows no
pale one. A spell the character cannot cast on itself shows no row. The
rulings are DECISIONS 2026-11-18.

**Abilities** files proficiencies, powers and languages by the buckets the
classes feature already uses for its category tabs, with a filter row when
more than one bucket is present. A row carries one d20 per throw, the
favourite star (the item's own `system.favorite`), show, edit and delete. A
pending pick (the classes feature's marker item) is listed under *Choose*,
and the classes feature's own render hook makes the row open the chooser.
Open language slots on a carrier item appear as a *Choose: a language* row
whose button runs the abilities feature's picker. The tab's toolbar adds by
hand: *Class proficiency* and *General proficiency* run
`abilities/add-proficiency.mjs`, which offers the list the button names (the
bound class's own proficiencies, or the world's general list) through the
classes feature's rung options and `<select>`, grants the pick as the type of
that list (so a definition on both lists carries the type of the button
pressed), and makes a blank ability of that type on *Blank* or when the list is
empty. It waits for the library and the bound class to load before deciding
the list is empty.
A pick the actor already holds adds another copy. *Ability* stays the
untyped blank, which files as general.

**Equipment** (`tabs/equipment.mjs`) is the body map made a list. The Load
header's underline is the encumbrance bar with the system's breakpoints as
ticks, beside the hands badge (used of budget, the active style, the clause
for hands no listed row explains — a light burning in no drawn source, a
piece of the mapper's kit the places cannot show) and the annotate chip. The
mapper's quill and parchment are listed at the hands while the role is held,
each row saying *held for mapping* and taking the hand's capacity. `loadBar`
draws the bar from two readings: core's burden as the fill, and the lib's
`carriedWeight6` — every item at what it weighs, clothing included — as a
dashed phantom running on from the fill, stopped at the end of the track when
the true weight is past the maximum. The difference is the label's second
figure and the bar's tooltip; the two agree, or a correction adds weight,
and there is no phantom. The left column lists every wear slot in the lib's
order, each a drop target: worn gear at its slot (resolved by the equipment
feature's `wearLocation`), a worn container with its capacity bar, its
header controls and its contents nested, and an empty slot as a hint. The
badge on a capped place is the lib's `slotUse`: magic items against the
form's capacity, armour and weapons against the one the body allows, clothing
against neither; it shows the larger count (`slotBadge`), carries both in its tooltip, and
the place is tinted when either rule is broken, a player's magic count being the
magic they know of (`slotUse` with a `viewer`). A cap that is an imported
figure (the ring place's, lib MODEL "Slots") adds the page it was read from or
that the Judge set it to the tooltip; unread, the figure after the slash is
blank, the tooltip names the pages that print it, and the place is never tinted.
A wielded weapon's row names the parts of its front attack in two tooltips.
The attack button's reads *Attack*, then each modifier the throw carries, named
by its source with the actor's own figure and joined by " · "; the damage
line's keeps the sentence saying where the die came from and adds the damage
modifiers the same way. The parts are the rows the roll itself would carry for
a front attack with this weapon, no target and no situational input, read from
the attack seam with no throw made (`previewAttack`; `attack-tips.mjs`), never
summed again here. Core's attack and damage bonus rows, which fold an actor's
active effects into one figure, are replaced by one line per effect with the
stored remainder left on the system's row (`splitRow`), and the loadout's effect
is named part by part from its ledger. A roll-gated modifier
that applies only in some case (a gate the roll reads, such as a target in a
condition) follows apart under "not counted, in some cases only", named with
the case it waits on (`rollGateHeldBack`). The attack tooltip closes on the
attack procedure's page reference. Only wielded rows ask, and the throw target
is not on the button's tooltip. The header AC
lists its own parts (`acTips`) and is unchanged.
`bridgeHands` folds the both-hands place into the main hand's when a weapon
is held in both — one row carrying both hands' labels and everything held,
keyed by the main hand so a drop on it still draws — and lists nothing for
it when empty, so the two hands stay separate targets; the folded row is over
when the equipment across both hands is more than two hands hold. A place
over its capacity is marked `is-full`; `is-over` is the drag state every drop
zone shares. The right column is a drop target for
taking things off: loose gear filed as weapons, armour, coin and valuables,
and gear; the unarmed strike when nothing is held; containers carried rather
than worn under *Stowed*; and *Kept elsewhere*, one row per place holding
the character's goods (the lib's storage providers), with deposit, retrieve
all, pin and open. Above *Stowed* the *Mount* rule states what the character
rides (the lib's `mountOf`): its name, what it bears against what it can
(`load6` and `capacity6`, the rider and their kit included; the load is blank
where the rider's body weight is not imported, its tooltip naming the page),
Dismount and
Open; on foot it is a hint. The rule, the row and the hint are one drop zone
(`data-mount-drop`): a monster let go there is ridden (`ride`), where anywhere
else on the sheet it is hired. An animal is seated by the lib's own drop hook
before the sheet sees it. The mount is one of the documents the sheet watches,
so the line follows what the mount carries. Row controls sit in three groups: the attack die, the
state toggles (draw or sheathe, wear or remove, grip, strap, light, ready a
torch, take out, split, favourite), and edit and delete.

**Set down.** A container's header carries, beside fold, lock, pick, bash and
empty, a *Set down* control (`containerControls`, `canSetDown`) that calls the
location feature's `setDown(actor, item)`. It shows only to the character's
owner, never on a token's own actor (an unlinked token's actor is refused for
every seat), and only on a container carried at the top level (one inside
another goes down with the container it is in); a locked container keeps the
control, since it goes down whole with its lock in its flags. The pile it makes
and how it is restored are the location feature's
([MODEL](../location/MODEL.md) "On the ground"); the sheet only words them.
While the pile holds the character's goods, *Kept elsewhere* lists it as "On
the ground · <container>" (`groundRowOf`, from the facts `pileRowFacts` reads
off the pile: the container's name now, else the one it was set down with). Its
row carries an *At risk* tag in the warning tone, an item count whose tooltip
lists the viewer's goods as "name ×qty" joined by " · ", a fold toggle, and the
controls *Pick up* and *Open*. *Pick up* is the retrieve-all action with its
own icon and a tooltip that says where it puts the pack back, "back to" the
worn slot's label or "carried" when it was not worn. *Deposit* and *Pin* are
absent for a pile (a pin would give reach to it from anywhere), and picking up
is not reach-gated. *Open* opens the pile's own sheet, whose Storage tab shows
to a seat that observes the pile, so it is offered to such a seat: a pile row
whose pile the viewer does not observe has no *Open* control and its name is
plain text (`canOpen`, the pile's `testUserPermission` at OBSERVER; every seat
observes a pile unless a Judge sets its default lower).

**The row unfolds.** The fold toggle is a real button with `aria-expanded`,
labelled "Show" or "Hide what is in the pile"; the list is closed by default and
the sheet remembers which piles it opened (`openPiles` in its own state, handed
to `buildEquipmentTab`), so a redraw keeps them. Under the row, one line per row
the pile holds, the container and the rows inside it as the pile stores them
(`pileLines`): its name, "×qty" for a stack, and "in <container>" for a row
inside one. Each line a viewer may take has a *Take* button; a stack also has a
labelled number box (min 1, max the count, the count as its placeholder; blank
takes the lot). The box is a staging pick (`data-pick`, no `name`; keyed on the
pile's id and the row's, `pileTakePick`), so typing in it submits nothing and
a redraw keeps it. The sheet is the pick-aware kind (`PicksMixin`) for that.
*Take* is `takeFromPile`, which spends the pick and calls the storage lib's
`retrieve(pile, character, [{id, quantity}])`; the storage lib relays it to the
Judge's seat where this seat does not own the pile, and what it takes lands on
the character without the owner's stamp. Taking a container takes what is in it
with it, whole; taking a row out of one lands it loose, its pointer dropped. A
line is takeable (`canTake`) by a seat that owns the character, where the row is
stamped to the character (the owner takes their own goods from anywhere, as
*Pick up* does) or the character reaches the pile (`depositReach`, anyone there
takes any row; the location MODEL's "Who may take").

**A bystander's row.** A character holding none of a pile's goods but reaching
it, while it holds anything, is listed under *Kept elsewhere* too
(`buildEquipmentTab`'s walk over the providers; `depositReach` is asked, as
`standsAtPile` does in the storage lib). Its label names the owner,
"On the ground · <owner>'s <container>" (`groundOf`; the owner's name is read
from the owner's actor, else the one the pile was made with), with the *At risk*
tag, the line "<n> item(s) · you are standing at it" (everything on the pile)
and the same unfolding list with *Take* on every line. It has no *Pick up*,
since nothing on it is stamped to the viewer, no *Deposit* and no *Pin*, and
*Open* where the viewer observes the pile. It is not part of the Load tooltip, which names only
the viewer's own set-down packs, and not a choice in the coin order. Whether a
row is listed is read at each render, and a move of the character's token or
of a pile's re-renders the sheet when it changes which piles the character
reaches (`movesForPiles`, `pileReachKey`; every other token's move is
unwatched), so the row comes and goes as the character walks up and away.

**What a pile does to the rest of the tab.** The Load figure drops by what was
set down, since the sheet's load reads the character's own items, and its
tooltip names the containers on the ground. The
tab adds no pile to the coin order's extra places, and a pile takes no
arriving coin (`takesCoin`, the location MODEL), so it is never a receive-into
choice. Coin set down in the pack is kept at the pile like any place's, so the
pay-from choice can still name a pile that holds the character's coin. The
sheet re-renders when any pile is deleted (`watchPile`, on the pile's own flag,
since a deleted pile is already out of the providers) and when what a pile
holds changes: a pile is one of the lib's providers, so the sheet's item watch
already names it, and the render is debounced, so a take of several rows draws
once.

A drop of the character's own item onto a slot wears or draws it (out of a
container first; a torch stack dropped on a hand place readies one torch into
the hand, as the equipment feature's `prepareTorch` with `draw` does), onto a
container stores it, onto the loose column takes it off or out. A weapon
dropped on a hand is drawn into that hand by name (`drawInto`); one drawn by
its row control or its own sheet is placed by the resolver — the main hand,
unless another one-hand weapon already holds it and no shield holds the off
hand, then the off hand — so a second weapon lists opposite the first, and
never both under one hand. Sheathing forgets the hand. The hands badge on the
Load rule states the hands no row explains beside the count. A stack
let go on another row of the same thing joins it (`joinInTurn`, after any fold the move queued: the same
stack signature, owner and container), once the move has put the two in the
same place. Coin is never copied: off another actor it is handed over, and
from a compendium or the sidebar it lands on the row of its own kind (the
lib's `landCoin`). A dropped place is pinned; any other actor is hired, as
the system's sheet does.

A stack with a wear slot carries the split control, which takes ONE out to
wear it. Any other stack of two or more carries **Divide the stack**, which
asks through the lib's one prompt (`promptDivide`): a count, and that many go
into a row of their own beside it. A count that does not fall strictly inside
the stack, none included, is refused with a warning. A coin row shows its
count, and its line states what the row is worth and what it weighs; a row a
payment empties is removed.

Under the carried rows, the **Purse** rule states what the coin on hand and
the coin kept at places are worth, and holds the lib's coin-order block: the
store a payment draws on first, the store arriving coin lands in, and the
gather control while a fold would take a row away. The block is offered every
store the tab lists (loose, each container, each place under *Kept
elsewhere*) and is absent while there is nothing to choose and nothing to
fold (docs/lib/MODEL.md, "Currency").

**Stats** is what is not a throw. The six attributes in the design system's
attribute boxes, editable, with the modifier under each and no die; the
system's Modifiers summary and Scores Generator as chips. **Training** is
the one editor of the class training effect, at the finest grain the grammar
has: the five styles; every weapon of the equipment table as its own pill
(name and damage-type glyph, the same in every arrangement), placed once
under whichever organisation the viewer chose with the view button — by
category, by size, or ungrouped (`equipment/training-view.mjs`; the choice
is a user flag, `trainingView`) — each group header captioned with its tier
and toggling its whole clause; every armour rung, lit to the ceiling, and the
shield as its own slot, lit by the Weapon & Shield style. Each pill is lit by
the attack roll's own proficiency test (gold under Weapon Focus or a
specialisation), names in its tooltip every source beyond the class that
grants it (`classes/training.mjs` `trainingProvenance`), and wears a dot
where a hand moved it off what the class prints (`editedSlots`). The pencil
arms the pills for an owner — a pill another source lit refuses the click
and says why; a character with no training effect gets one, stamped by hand,
on the first edit — and *Reset to class* re-applies the printed training
while a departure exists. A note names the effect the edits write. While the
pencil is armed the Weapons block also draws the book's printed groups as
quick-select buttons (`panels.stats.training.shortcuts`, `trainingShortcuts`
in `tabs/stats.mjs`): one row per imported list (narrow, broad, martial,
Weapon Focus), one button per option by its printed words
(`training-view.mjs` `shortcuts`). The restricted level's single picks are
the pills already and a combination option names no set, so neither has a
button. A press resolves the option's weapons from its id at the press, adds
them to the class grant when any is missing and removes them when all are
there, and writes through `canonicalGrant`, the pill's own path
(`toggleTrainingShortcut`): a size clause the press takes a weapon from is
rewritten into the weapons it still holds. A button stores nothing. Its face
is how much of its weapons the grant a press rewrites covers (the weapons
change of the first training effect carrying one; all, some or none;
`aria-pressed` true, mixed or false, with a covered-over-total count), so two
buttons may hold one weapon. Its tooltip names the list, the marker, the page
and how many of its weapons are in the grant. Under the category arrangement
each group header's tooltip names the printed options that hold its weapons,
with their pages, and says where they fall short: that none holds them, that
no single option holds them all, how many are in no option. With no list
imported the shortcuts draw one caption row, *Printed groups*, with no buttons,
whose tooltip is the pages that print the groups, and the headers' tooltips are
their labels alone. Ruling:
DECISIONS, "The book's printed groups are shortcuts to the one training
setting". Movement
by mode (fields freed when the system's
auto-movement is off), vision light by light (daylight ∞, the dark at 0′ or
the sense's reach, each light source's reach, the two dark senses), the
vitals (HP current over full, the hit dice with a roll that writes a new full
total after confirming, by the classes feature's rules (docs/classes/MODEL.md,
"Hit points"), AC with and without the shield and unarmoured, each tooltip
naming the armour core sums (docs/equipment/MODEL.md, "Armour class is the
system's sum"), the AC modifier, cleaves, mortal wounds), and the throw group (`buildThrows`): the
targets — attack throw, saves, adventuring throws, healing rate, and morale
where the character `carriesMorale` — and, under their own *Roll modifiers*
subhead, the four modifiers a roll adds: the save modifier, the initiative
modifier and the two surprise modifiers. This is the pen for what Rolls
shows. Initiative and the two surprise rows carry a note beside the label, the
signed figure Rolls adds (prepared data), each with a `data-tooltip-text`:
surprise names the stored value and the effects' share, initiative (whose
total folds in more than its stored modifier) names no parts. The AC rows and
the save modifier carry no lump of what effects add: their tooltips state the
stored value, then one line per active effect that changes the field, in the
order Foundry applied the changes (`effectBreakdown` over `effectLines`,
docs/lib/MODEL.md, "A non-character's Armor Class and save"), each by the
effect's name with the condition its change belongs to where the two differ,
and the signed step read from the effect at render. A line for an effect that
sets, multiplies or bounds the figure says the change's type after the name, in
Foundry's own word (`stats.partKind`, "{label}, {kind}: {value}"; the words are
`kindWords`, docs/lib/MODEL.md, "An effect's step is named where it is shown").
A line for what the effects
moved and no line accounts for follows only where one exists, labelled with the
system's own "Other Effects" string. The shape is the system's attack-card
breakdown; the loadout effect is counted in the sum and listed by its own parts
(`typedLines`), never twice. The overridden-input tooltip (`stats.effectiveTip`)
states the figure in force, no share, and is unchanged. A retainer gets its wage and loyalty fields. Every field the tab can write holds
the STORED value (`storedSystem` in view-model.mjs — `actor._source.system`),
never the prepared one an Active Effect has already added to; the AC
breakdown, the initiative display and every other read-only figure stay on
the prepared data. A field whose path an effect touches (`actor.overrides`)
is marked `is-overridden` at render, and its tooltip names the figure in
force. The Class tab's level and XP inputs are stored-sourced the same way.

The hit point maximum's tooltip and the line under it are the classes
feature's per-level record (docs/classes/MODEL.md, "Hit points";
`hitPointAuditText`), set as `data-tooltip-text`, which core's tooltip manager
reads before the `is-overridden` mark's `data-tooltip`; the record's tooltip
therefore carries the figure in force itself.

**Class** shows the bound class document (opens on click), the level and
title, the XP pair and the free-text class field, with chips for the class
picker and the Scores Generator. Bound means the actor's class flag, written
only by the class picker's apply, names the resolved class by uuid or key
(`classIsApplied`); a class found only by the typed class name shows that name
under the unbound note, with the picker offered. While the XP bar is full a gold band names
the level advanced to and the *Level up* button opens the classes feature's
wizard. Underneath, a preview built from the same `classUpdateData` the
wizard writes with: every field the next class row changes, from → to; the
awards fixed at the next level; the choices owed. A class stating paths gets
one select per group, writing the choice to the class ledger.

**Magic** appears when the system's spells are enabled or the bound class has
a casting tradition. The classes feature's casting strip mounts at the top
with its per-list pips off (`castingStripElement(actor, app, {traditions:
false})`): the rest control and the power line. Under it `buildMagicTab`
(`tabs/magic.mjs`) draws the repertoire from `spellStanding`
(`scripts/magic/cast-capacity.mjs`), in one of two modes.

*By list*, where the bound class casts from at least one list: a group per
list, in the class's order (`[data-list]`), headed by the list's label and
the class's name. Each level under it that has a slot row or a spell carries
that list's slot figure, used over the maximum, read from the class's slot row
at the character's level and the actor's pools; its tooltip names the class,
the level and the class document's own page reference. Beside the figure is
one hand pip per slot: a button for a seat that owns the character
(`actor.isOwner`), an empty one spending that slot and a filled one giving it
back (`poolSlot`, the classes feature's `adjustPool`), and a mark with no
control for any other seat. A list that is a points pool carries its figure
and a minus and a plus on the heading (`poolPoints`), a ladder its line, and
neither has a slot row per level. A spell stands under every list of the class
it names, at the level that list gives it (`levelUnder`), so a spell on two
lists is two rows with one item id. Each row carries its list as
`data-tradition`, and a lists line that names the other lists the spell
stands on, with the spell's own page reference in its tooltip. Spells that
name no list the class casts from follow under "Other spells"
(`[data-list-other]`), by the level on the spell.

*By level*, for a character with no class bound or a class that casts from no
list: the repertoire by level with the system's slot pair (used, and the
editable maximum). The figure's tooltip reads the bound class's slot row at the
character's level (`slotsOfClass`): where it gives the stored maximum, the
class, level and the class document's page reference; where it gives another,
the maximum is typed, its input carries the `is-overridden` mark and a tooltip
naming the figure the class gives; with no class, or no row at that level, the
tooltip carries the section reference alone.

A row (`spell-row.hbs`) carries the spell's cast count, which is one figure
on the spell and so the same under each list, a Cast control, show, edit and
delete, a summoning spell's figures and the Declared tag. In the by-list mode
it also carries the cast's gate (`gateOf`): what a list raises against the
cast, read with the cast's own reading (`spellCapacity`) and judged by
`listGate`, which the gate claimant judges with too. The list's own slots at
that level are all used, or the spell's own flag names a list and none of
them is the class's. A seat that
is not a GM reads the reason on a line of its own under the row and a Cast
that is off; a GM reads the warning there and a Cast that is on. A spell that
names no list at all, and a spell with a cast declared and waiting, carry no
gate. Cast sends the row's list (`item.use({skipDialog, tradition})`), and the
cast spends the slot of the heading it was pressed under
([magic MODEL](../magic/MODEL.md), "Casting a spell" and "A cast the window
does not take").

**Service** is the hireling's side of its record, shown while
`system.retainer.enabled`: the henchmen feature's Service panel
([henchmen MODEL](../henchmen/MODEL.md) §4d), which this sheet renders from
`buildServicePanel` and whose loyalty and morale rows throw through the
sheet's own `roll` action and pin through `pinRoll`. The band's in-service
chip names the employer and opens the tab; it carries a dot while the
calamity throw is owed. The panel's own actions (the Judge's throws, the
compensated toggle, Pay wages, opening the employer) are the sheet's
`service*` and `toggleCompensated` handlers, each a call into the henchmen
feature.

**Followers** renders the employer's hirelings as compact Follower Cards
([lib FOLLOWER-CARD](../lib/FOLLOWER-CARD.md), "The compact card") in the
henchmen feature's buckets — the system's character henchmen and the
module's monster henchmen alike — and the Roster chip. The card draws the
employer's controls itself (Show, Dismiss, the morale and loyalty throws)
when the seat owns the employer (`controls: actor.isOwner`); they dispatch
this sheet's `hireling*` actions, which resolve the follower by the
wrapper's `data-actor-id`, or, on an Org chart card, the nearest `data-uuid` (lib's leader
wrapper). The wage line beside it is the henchmen feature's
`wageBill` ([henchmen MODEL](../henchmen/MODEL.md) §4c): what a payday would
bill now, with the Pay wages chip, while anything is due, and what the
payroll costs a month otherwise, with the days until the bill's `nextDue`
and no chip. The chip calls `payWagesFor`.
The line is absent for a character with no follower and no paid unit.

Once the character has a follower besides itself, a three-button switch under the rule
line (Cards, Org chart, Locations; `aria-pressed` on the current one) chooses how the tab
draws them. The choice is `#ui.followersView`, kept for the sheet instance and cards by
default; `followersViewOf` returns the cards for an unknown choice or a lord with no
follower left, so the tab is never left on a view with no switch. Cards is the tab above,
unchanged. Org chart and Locations are lib's `serviceChartContext` and
`serviceLocationsContext` ([lib ORGANISATION](../lib/ORGANISATION.md), "The Followers tab's
service mode"), built by `_prepareContext` for the view in use only, over `serviceNodes`
(henchmen [MODEL](../henchmen/MODEL.md), "Who serves whom"), and drawn through lib's
`org-chart.hbs` and `org-locations.hbs`. The sheet takes `orgOpen`, `orgToggle`,
`orgExpandAll`, `orgCollapseAll`, `orgSendOut` and `orgRecall` from lib's `ORG_ACTIONS` by
name, never the whole map (its `hirelingShow` would replace the sheet's). `followersView`
and the four looking actions are view actions, so an Observer may switch views and open
or fold; Send out and Recall follow the seat's ownership of the character. The tree scrolls
sideways inside its own box (`acks-extras-org__scroll`) in a narrow window.

**Notes** is the character's notes as prose with an edit toggle, and the
influence feature's relationships (attitude items) as rows: open, drag to
another actor, delete.

**Effects** (`tabs/effects.mjs`): timers — every effect with a duration and
every light burning — each with its bar in the tone of what it is (amber
mundane, the magic tone for a spell's effect, red for a condition, green
otherwise), with douse and shutter on a light, toggle, edit and delete on an
effect, and a star; the riders on a save, each with its clock and the save's
die; what the module manages (the managed effects, locked, each with an open
control — except the training effect, whose control goes to the Stats tab,
the one editor of what it holds); the
resources — rations, oil, torches from the stacks on Equipment, fate points
with spend and award while Heroic Fate is on, and a caster's pools — each
with a star; and the
modifiers in force with toggle, edit, delete and an add control. An effect's
timer row and a modifier's row drag as the effect (core's sheet drag, by the
row's `data-effect-id`); a light's row does not.

## The fold and the pins

The folded card's bar holds the starred rolls as quiet roll chips (the
wielded one ringed; a post row's chip carries the eye), the starred timers as
filling chips, and the starred counts with their number. A roll no item owns,
a timer and a resource pin on the actor's sheet flag; an item's rolls pin
through the item's own `system.favorite`.

## Read-only seats

Beside the frame's fold and tab change, the sheet keeps live for an observer
the rail menus, a roll (as the system's own sheet lets an observer roll), and
anything that opens another window; every owner control is not rendered at
all.

## What the injectors do here

`ownsSheet(app)` (`lib/util.mjs`) is true for every window this module draws.
The casting strip, the Storage tab and the roster header button stand down
on it; every other core-sheet injector gates on a selector this sheet does
not carry and falls through. The classes feature's pending-choice hook still
wires the *Choose* rows, which carry the item id it looks for, and its class
drop still opens the picker.

## Re-rendering

The sheet re-renders on the actor's own changes as any document sheet does.
It also watches the actors it shows off other documents — hirelings, storage
providers — and the formation feature's light and role hooks, and re-renders
debounced.

The wage line counts days on the world's clock, which no document change
announces. The sheet keeps the line's figures from its last render
(`wageLineKey`: what is due, and the days until more is) and on
`updateWorldTime` re-renders only when they have changed, so a clock that
moves by rounds or turns re-renders nothing.

## The magic tone

The design's violet has no token in the vendored design system, so the
stylesheet mixes it from the spot colour and the ink (`--acks-extras-magic`
on the sheet root) and it follows both seats. A published token would replace
the mix in one place.

## The official sheet (PDF)

`scripts/character-sheet/pdf/` reads a filled copy of the official fillable
character sheet onto a character, and its domain page into the character's
domain, and writes a character into the Judge's own blank copy. Both
directions use one field table and one record.

**Where it opens.** A character's window menu carries *Official sheet (PDF)*
for an owner (`getHeaderControlsActorSheetV2`). The Actors directory carries *Import sheet* for a seat with
`ACTOR_CREATE`, which opens the window on a new character. The *Official
Character Sheet (PDF)* macro in the module's macro compendium opens it on the
selected token's character, else the user's own. One window per character,
and one for a new character, which re-keys itself to the character an import
made and keeps its id; *Import sheet* pressed while it is open opens the next
new-character window under a free id. The API is
`acksExtras.characterSheet.pdf`.

**Reading the form** (`form.mjs`). The file is opened in the browser by the
vendored pdf.js (`openBook`) and its widgets are read off every page's
annotations. A widget is found by `hash36` of its field name in
`form-keys.mjs`, which maps the hash to a module key (`score.str`,
`gear.backpack.list`, `hench.2.hp`) and a kind. A file whose fields cover
less than `FINGERPRINT_SHARE` of the table is refused; a printed or flattened
sheet carries none. The same check refuses a blank that is not the form.

**The plan** (`parse.mjs`, `plan.mjs`). The read values become a plan:
numbers out of `14+` and `40 - 10 = 30`, an ability as name, pick and rank
(a name written twice is rank two), a gear line as count, name and place, a
henchman slot as a record. `match.mjs` finds what the world holds for each
name — class by name then key, an ability with its pick, a spell, a language,
a roster henchman, the coin a box counts — and writes nothing, so the window
shows what will match before the Import button is pressed.

**The import** (`apply.mjs`). The order is fixed. The class goes first
(`applyClass`), because binding one writes what a class decides. A character
already bound to that class at that level is not bound again. Abilities,
languages, gear, weapons, coin and spells come next, because their Active
Effects feed the totals. Then the plain values are written, and then the
checks are read off the prepared character. A report lists what was written,
what was added, what to check and what was not found.

- **A check is never a write.** With a class bound, the sheet's saves, attack
  throw, title, XP to next level, hit die, cleaves and spells per day are
  compared with the class's and offered with *Keep sheet value*
  (`keepSheetValue`). A value an Active Effect sets now (`actor.overrides`) is
  reported with the effect mark and no Keep, because writing it as a base
  would apply the effect twice. Values the system derives — score modifiers,
  the attack row, the three ACs, movement while it is automatic, initiative,
  encumbrance, healing rate, each weapon's and each ability's throw — are
  checks only.
- **Gear** lands through the equipment builder (`buildGearData`,
  `deliverItems`), so a line nothing answers still arrives as a named item.
  What the character already carries answers the lines (`answerGear`, before
  anything is written). A name carried as a stack is answered by the stack,
  every row of it, for every line naming the item: the first line is checked
  against the sum of the lines and the rest owe nothing, so a sheet listing
  one item twice is not counted twice on a re-import. A name carried as
  separate copies (rows with effects of their own) is answered by rows
  counting their own quantity until a line's count is met, and a line lands
  only what no copy answers. Things are put on the body before any
  are packed (`placeItem`), so a backpack on the back can take the backpack's
  list. A weapon is drawn only into a hand: listed at the belt or on the back,
  it stays carried. The sheet's backpack, sack and pouch lists go into the
  character's container whose name carries that word; with none, the item
  stays loose and is a check. Hidden gear lands and is named in the notes.
  A stack whose count differs from the sheet's is a check, never changed.
  The placements run with the character's hands held and are settled once
  after the last (`docs/equipment/MODEL.md`, "An import holds the hands"), so
  no placement raises a hand-overflow notice. When the settle carried
  anything, `report.hands` is `{used, budget, carried}` (carried items labelled
  `Name ×count`), and the window shows it as a *Hands* section after the
  counts line (`handsText` in `app.mjs`, `pdf.hbs`).
- **Coin** is credited only up to each box's count (`creditCoin`), copied
  from the character's own coin of that metal, else the world's coin named
  for it. A box with neither is *not found*: no coin is built from a rate. A
  box counting fewer than the character holds is a check; nothing is taken.
- **Henchmen.** A slot naming a roster member brings that henchman up to the
  sheet: class, values, powers and equipment. Loyalty is the roster's and is
  only checked. A slot naming no roster member is made and enrolled
  (`enrollHenchman`) when the reader ticks *Create the henchmen the roster
  does not hold* and the seat may create characters; otherwise it goes into
  the notes whole.
- **The domain page** (`domain-page.mjs`) goes into an `acks-extras.domain`
  actor (`docs/domains/MODEL.md`) on a GM seat, while *Write the domain page
  into the character's domain* is ticked. The domain is the one the last
  import wrote, else the one the character rules under the page's name, else
  a domain of that name nobody rules, else — for a page naming none — the
  only one the character rules (`sheetDomain`); with none, a new domain is
  made, created bare and then written. `domainUpdate` writes what the domain
  keeps a field for, matching rows before adding any, so a re-import adds
  nothing:
  - the name, the ruler (the character, and the page's ruler as the name),
    the region as the classification, morale, tribute paid, and the lord's
    favors and duties;
  - structures by name, with a count only where the name was written with
    one; the page's capacity is the row's, stored per unit;
  - hex rows by number, as hex labels where every word of the number carries
    a digit and as a label otherwise, revealed. A page listing no hex gives
    its hexes and peasant families as one tract, written only into an empty
    territory or into that same tract;
  - urban families onto the one settlement no map holds and nobody named, or
    a new one where the domain holds no settlement;
  - each revenue and expense row onto the side its families column matches:
    the peasant count, the urban count, or both. A blank column is the
    peasants' where there are no urban families. A rate sets that side's rate
    and clears its flat figure; a total alone on one side is its flat figure.
    A row matching neither is not written, is a check, and goes to the notes.
    The fifth income row is an other-revenue line by its label;
  - vassal rows by domain name, the page's name as their ruler. The page's
    tax is all the vassal pays, so the row keeps its extra tax apart. A row
    naming a vassal domain actor is that actor's and is skipped.

  What the domain works out for itself — families, hexes, the stronghold's
  capacity and value, each line's total, tribute in, the month's total — is
  checked against the written domain (`domainChecks`) and listed with the
  character's checks under the domain's name; a sum over rows some of which
  give no figure reads "at least", a month over unset lines "over the lines
  set". The boxes the domain keeps no field for, and each hex's revenue, are
  a notes block in the domain's `system.notes`, replaced on re-import as the
  character's is. A player's seat, an unticked box, a world that has not been
  relaunched since the domain type arrived, and a create that fails keep the
  page in the character's notes as tables. The report says where the page
  went, with the domain as a link.
- **The notes block.** Whatever has no field — unmatched names, the domain
  page as tables where it was not written into a domain, tick grids, gems,
  birthplace, magic facilities, a weapon's initiative — is one block in
  `system.details.notes` (`notes.mjs`). The record keeps the exact block, so
  a re-import replaces it; once the reader edits it, it no longer matches and
  the next block is appended.
- **The record** is `flags.acks-extras.sheetPdf`:
  `{importedAt, fields, unmatched, notes, domain}`. `fields` is every filled
  box as read, stored expanded (an update expands dotted keys) and read back
  flat by `recordedFields`. `unmatched` lists the names in the character's
  own boxes that the world could not answer. `domain` is `{uuid, notes}`: the
  domain the page went into and the block written into its notes, carried
  past an import that wrote none. Each import replaces the record whole.
- A chat message lists what the import added, as chargen does.
- `record: false` leaves the notes block, the record and the chat message to
  the caller, and hands the notes rows back as `report.noted` beside the
  unmatched names. The importer's characters from a page take it
  (`docs/importer/MODEL.md`, "A person the page prints in full").

Re-importing the same file onto the same character adds nothing, writes
only what changed, and replaces its own notes block. An item deleted since
lands again.

**The export** (`export.mjs`). `sheetValues` reads the prepared character,
so the sheet shows what is in force, effects included. Boxes the character
keeps no field for come back from the record: tick grids, magic facilities,
birthplace, size, gender, gems, a weapon's initiative and a henchman's
movement and attack lines. The domain page comes back from the record too,
unless the Judge exports and `sheetDomain` finds a domain. Then the page is
the domain's (`domainPageValues`), written the way the import reads it back:
a line set on one side as that side's rate over its families, a line set on
both as one shared rate or its total alone; the month's total only when no
line is unset; vassal actors before vassal rows. The record supplies only the
boxes the domain keeps no field for, and each hex's revenue by its number.
The page prints no row for other expenses, so they are named as left off. So do the names the record lists as
unmatched — a homebrew proficiency, a language, a ritual, a coin box in a
world with no coin — in the boxes the sheet had them in. A name the world
could answer and the reader deleted since stays deleted. Gear is gathered by
where it is worn.
A container's contents go under that container's name, and concealed contents
go under hidden. A loose item, or one in a container the sheet has no box
for, goes under the backpack and is counted. A carried weapon the record read
at the belt or on the back goes back there. A table longer than the form's
rows is cut, and the window names what was left off. The filled form is
handed to `saveDataToFile`.

**The blank form** (`blank.mjs`) is a book in the importer's registry
(`BOOKS.sheet`, marked `form`), so it is put on the server or connected on a
seat in Your Books like every book. The export writes into a fresh copy of
the file the importer holds open on this seat (`bookBytes`); with none open,
Export is disabled and the window offers Your Books. The window re-renders
on `acksExtras.bookOpened`, which the importer fires as each book opens.
Because it is a form, the importer refuses a copy without the form's fields
when it is opened, before the shelf can upload it, and its shelf journal is
created at Observer for every player. A seat its journal is not shared with
does not open it from the server and exports only from its own copy.
