# Places, storage and markets

A **place** is anything that holds things: a duchy, a town, an inn, its cellar,
and the chest in the cellar. They nest, they hold goods and living things, and
some of them have a recruitment market. One actor type covers all of it.

## Make a place

1. Open the **Actors** sidebar tab. Press **Create Actor**.
2. Type `Riverside Inn` under **Name**. Pick **Location** under **Type**.
3. Press **Create Actor**. You see **Place inside**.
4. Press **Place inside**. Type `Cellar`. Press **Confirm**. You see **Location: Cellar**.

   ![](../releases/v4.0.0/location-sheet.png)

   *A place inside another, with the one around it above its name.*
5. Open the **Judge → Settings** tab. Type `8` under **Identical instances**.
   Open the **Place → Contents** tab. You see **×8**.
6. Open the **Notes** tab. You see **Judge's notes (private)**.

   ![](../releases/v4.1.0/location-judge-notes.png)

   *A place's private record, beside the shared one and readable only by the
   Judge.*

## Say who is here

A deleted actor leaves a struck-through row, kept so you can act on it.

1. Open the **People → People** tab. Open the **Actors** sidebar tab. Drag **Marcus** from the sidebar onto the window. You see **Marcus**.
2. Press **No longer here** on **Marcus**. You see **Nobody is recorded here**.

On a place with a market, **Influence** on the **People** tab asks which
character is speaking and opens the Influence window for them, with any
slander held at that place as a row ([influence](influence.md)).

A place a domain holds names that domain on its **People → Factions** tab. A place inside
a held one names the domain that holds the place around it. Which places a
domain holds is kept on the domain's own sheet
([Holdings](domains.md#holdings)).

### See which domain holds a place

1. Open the **People → Factions** tab. You see **Barony of Reed**.

   ![](../releases/v11.8.0/location-domain.png)

   *A town a domain holds, naming the domain on its Factions tab.*

A place's notes have a tab of their own, **Notes**. Everyone
who can see the place reads its shared notes there, and its owners can write
them. Beneath them a place also keeps a private record, which only the Judge
can read. A place with either written on it is kept when **Clean up empty
locations** clears empty places at world start, and so is a place keyed with
things ([Searching a scene](scene-search.md#key-a-place)), even with no token
on a map.

## Link a map to a place

The link is never made automatically: most scenes are battle maps and lighting
tests.

- **Scene config → Place** links a scene to a place already made.
- Right-clicking a scene in the Scenes sidebar tab offers **Create Place for
  Scene**, or **Open Place** once it is linked.

A place an adventure's
import made belongs to a map that stays on the shelf until you take it out; the
Judge's place sheet shows the map's name and *on the shelf* on **Contents**, and pressing
it brings the map and its places into the world
([Taking a map out](importer.md#taking-a-map-out)).

A place dropped on any scene is a point of interest
([formation](formation.md#points-of-interest)). A quarter drawn as a district
can name a place as its own from the district's sheet.

## Mark a place's role

A place can have a **Role**; **City gate** is the one offered. The Judge sees
the picker, players a tag. The points-of-interest step of a settlement import
marks a book's gates for you.

On a gate placed inside a place that has a market, or anywhere below one:

1. Open the **Place → Contents** tab. Pick **City gate** under **Role**. You see **Point of entry:**.

   ![](../releases/v9.7.0/location-role.png)
2. Press **Riverside** on **Point of entry:**. You see **Ventures**.

The link beside **Point of entry:** opens the market's **Ventures** tab, where
entering is charged. A character standing at the gate's token counts as
standing at the market, so they can enter, trade and store goods there even
when the market's own token or map is elsewhere. A market without a gate is
entered as before. A gate with no market above it tells the Judge so; an
imported gate finds its market once the settlement's market step has run.

## A place that is a lair

A place an adventure's import makes for a monster's lair opens its **People** tab
with that monster's line, for the Judge alone, marked **Lair** and **Not rolled
yet**. The die on it throws the monster's own in-lair count and writes the line,
hidden from players; a party arriving on the lair's Scene rolls it the same way
([formation](formation.md#overland-travel)). It rolls once: take the line off to
roll again. A lair in a compendium rolls only from its world copy, which
dragging it into the Actors sidebar makes. Any other line can be marked as in
its lair, a person's and a group's too, and a creature can stand on two lines.
A Region can say it for everyone in it, on the **Lair** field of its
**ACKS Encounter Zone** behavior: a Region over the whole map or a smaller one,
whose answer then wins. A mark you set yourself stands.
The mark goes with the bodies onto a map, where a token's controls show and
change it, and a Diplomacy or Intimidation roll reads it
([influence](influence.md)).

## Store goods there

With several characters to leave goods from, the window asks whose they are under
**From**; with one, it takes that character's.

1. Open the **Place → Storage** tab.

   ![](../releases/v11.14.2/location-storage-off.png)

   *A place that holds no goods yet.*
2. Press **Hold goods here**. Press **Leave something here**.
3. Pick **Marcus** under **From**. Tick **Rope**. Press **Leave it here**. You see **Rope**.

   ![](../releases/v11.1.0/location-storage-player.png)

   *A place that holds goods, a character's rope kept there.*

4. Press **Take it back** on **Rope**. You see **Nobody is keeping anything here yet**.

**Leave something here** is on the **Storage** tab of the place's sheet (a seat
with Observer or Owner on the place) or of your own character's sheet. Dragging
an item from a character's sheet onto the place's sheet does the same; one from
the Items sidebar or a compendium belongs to nobody yet, so that drop is refused
with a notice. A hoard goes to a character first (or to the party's pack mule)
and is stowed from there.

Goods are grouped by **whose they are**: a warehouse holding three characters'
gear is three inventories in one actor. Each character sees **Take it back** on
their own rows; the GM sees it on all of them. A player need not own the place
to leave goods there or take their own back.

A new location, and every place an import brings in, holds no goods until you
press **Hold goods here**, pick it under **Add a place** in the storage manager
(which also takes a cart, a stronghold or any actor that is not a character), or
drop an item on its sheet. The manager lists every place that holds goods, empty
or not, and only those are offered under **Move to**. A place that holds goods
is kept when **Clean up empty locations** clears empty places at world start;
**Stop holding goods** turns it off again.

One of those piles is **the house**: what the place itself owns rather than what
somebody left there. A player takes a row of the house only once the place's
owner presses the lock beside it (**Retrievable**) on the Storage tab, a spoil
marked with a bone included; no throw claims it.

### Pay the house

A fee, a toll or a gift, with no purchase. On the place's sheet:

1. Open the **Place → Storage** tab. Press **Pay the house**.
2. Pick **Marcus** under **From**. Tick **Gold**. Press **Pay**. The chat shows **Marcus paid**.
3. You see **Gold**.

   ![](../releases/v4.0.0/location-house-pile.png)

   *A place's own coin, paid in by a character.*

A blank count pays the whole stack. Exactly the ticked coins become the
house's own coin, shown as the **House** figure, whose tooltip names its coins;
there is no price and no change. A character out of reach of the place is
refused with the reason, and the Judge sees it as a warning and pays anyway.
The Judges and the character's owners get one whispered line saying who paid
what. Paying does not need the place to hold goods, and only the place's owner
takes the coin back, with **Take it back** or **Take everything**.

### What stored goods are

Stored goods are real items on the location actor, so an item that has left a
character genuinely stops weighing on them. Stowing is a **move, not a copy**:
the item leaves the character. The way back is a move too: a row dragged from the
place's **Storage** tab onto a character's sheet leaves the place. Only a seat
that owns the place can drag a row off it; anyone else presses **Take it back**.

> Attribution is a UI convention, not a security boundary. Anything that must
> genuinely stay private belongs on a GM-owned actor.

### When a place is deleted

Deleting a place returns its goods by default: each owner gets a container
named after the place. For the campaign where a sacked city takes your
warehouse with it:

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Pick **They are lost with the place** under **When a place holding goods is deleted**.
3. Press **Save Changes**.

### Coin kept at a place

Coin stows like anything else you carry: a coin row dragged onto a place or into
a pouch, or ticked under **Leave something here**. Part of a purse is left by
dividing the stack first ([the character sheet](character-sheet.md#coin-and-stacks)).

The module shows no **bank** column on any sheet. A balance in the system's own
bank figure is moved out when the world loads: a character's into their vault,
anyone else's (a monster, a hired unit, a token) into the coin they carry.

## Paying with coin kept elsewhere

Coin kept at a place is still yours to pay with: a payment draws on your stores
in [the order your sheet states](character-sheet.md#where-coin-is-paid-from-and-where-it-lands),
and arriving coin can be sent to a place keeping coin for you. How far that
reaches is the Judge's:

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Pick **Coin on hand only** under **Paying with coin kept elsewhere**.

   ![](../releases/v10.1.0/lib-coin-scope.png)

   *The world setting as the Judge sees it.*

3. Press **Save Changes**.

It answers for every payment that does not itself say where it happens — a
wage, a bribe, a fee:

- **All of it, wherever it is kept** — the default.
- **Coin on hand, and coin kept on the scene the payer stands on** — the
  strongroom of the town you are in counts; the one in the town you left does not.
- **Coin on hand only** — coin kept at a place has to be fetched before it can
  be spent.

What you buy, sell, import or commission at a market is paid with coin on hand
or kept at that market, whatever the world's setting
([markets](markets.md#coin-at-a-market)).

On the system's own character sheet the Money header gains two lines: how
much is kept for the character and at how many places, which opens the Storage
tab, and the same **Pay from** and **Receive into** choices the module's sheet
offers.

## Be somewhere to leave something there

A character's own sheet lists the places their goods are, under **Kept
elsewhere** on the Equipment tab, each row saying whether they can put something
down there from where they stand. The list holds **everywhere they actually keep something**, **wherever they are
standing right now**, their own vault, and any place they have **pinned**.
Owning a place, or marching with someone who owns it, does not put it on the
list by itself. Pin it while you are there and it stays.

A place that **is a map** is reached by being on it, whether or not it is the
map up on everyone's screen. A place that is not a map — a cart, a shrine, a
cellar — is reached by standing at its own token, or by a claim on it: your own
vault, a place you or somebody you are marching with holds, or one you have
**pinned** by dragging it onto your sheet. A character in a party has no token
of their own, so the party's token is where they are.

**Taking things back is never gated:** only leaving something NEW asks where you
are standing.

## Give a character a vault

A vault is a place of one character's own, which only they and their players can
reach. One is made the first time a balance is moved out of the system's bank
figure, or an estate is settled on the character.

A vault that is **deleted does not come back on its own**. On a Judge's seat:

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Press **Open Storage Manager**. You see **Give a character a vault**.

   ![](../releases/v11.14.2/location-storage-manager.png)

   *The Storage Manager: moving goods in and out of a place that holds them, and
   giving a character a vault.*

Pressing **Give a character a vault** asks whose vault it is and makes one on
demand. This is not the same as the manager's **Add a place**, which makes a
*shared* place — a wagon, a stronghold, an inn — that anyone with access can
reach.

## Add a market

**Acting as** shows once the world holds a character to act as.

1. Open the **Judge → Settings** tab. Press **Add a market**. You see **Hire**.
2. Open the **Market** tab. Pick **IV** under **Market class override**.
   Open the **Trade** tab. You see **Acting as**.

A market with no class posts no search. Five more tabs appear: **Henchmen**,
**Mercenaries**, **Specialists**, **Trade** and **Ventures**.

## Say what a market offers

What a place has to hire follows the imported tables until you change it. An
entry that is off, or has its own number, is told to the players unless
**Hidden** is lit. Then their boards read as the tables have it, and a search
costs its fee and finds what is really there.

1. Open the **Hire → Offered here** tab. Press **1st level can be found here**. You see **Hidden**.

   ![](../releases/v11.14.2/location-blocked-classes.png)

   *A market with one kind it does not offer.*

2. Press **Hidden**. Press **1st level can be found here**.

**Hire → Offered here → Mercenaries** has **People here**: whose troops the town
has to hire (RR 427). It follows the domain that holds the town until you pick
one. A type that people doesn't field is greyed out, and a right click offers it
anyway.

## Remove a market

Removing the market removes its data with it, not just the tabs.

1. Open the **Judge → Settings** tab. Press **Remove the market**. Press **Yes**. You see **Place inside**.

## Keep a gladiator school

A school is a faction of the kind **Gladiator school**, seated at a place. The
place's **People → Games** tab lists the schools that stand there. The faction's
leader is its keeper, whom a Judge names on its **Profile** as for any faction.
The player who holds the keeper then runs the school from the same window; the
keeper's purse pays and is paid.

These are a Judge's steps, from the place's sheet. The school's window opens by
itself.

1. Open the **People → Games** tab. Press **Found a school here**. Open the **People → Yard** tab.
   Press **Take a trainee**. Type `Flint` under **Name**. Type `100` under **Price (gp)**.
   Press **Take in**. You see **Flint**.
2. Press **Change this fighter**. Type `The Unbowed` under **Nickname**.
   Pick **Trained** under **How they stand**. Press **Keep**. You see **The Unbowed**.
3. Open the **People → Staff** tab. Press **Add staff**. Type `Sedge` under **Name**.
   Type `50` under **Wage (gp a month)**. Press **Keep**. You see **Sedge**.

Where a portrait stands in the **Yard** is how that fighter is doing: in
training, ready, booked for games, resting from a wound, or gone. The
booking, the training's end and the fighter's own sheet put it there; a Judge's
**Change this fighter** sets the training by hand.

**School → Terms**, a Judge's page, holds what everything is worked out from:
prices, months of training, upkeep, wages, rents, prizes and the throws. Every
term is blank until you type it or an import fills it. One left blank is asked
for, unless its hint says what blank stands for. The worth of a fighter with a
level is typed on that fighter, under **Change this fighter**. The books: AX3 pp. 104-106 and AXIOMS 4. AX3's
three schools import as factions with their terms filled in.

- **End the training** throws for how it ended, once its time is over. A Judge
  may do it early.
- **Rent out** rents a fighter for one contest: the rent comes in, the throw
  says how it went, and a win's prize goes to the fighter. A right click changes
  the sums, says how it went by hand, or keeps the fighter's own price.
- **Send to the games** puts a fighter on the card of a place that holds games.
  The rent, the prize and the record follow when that contest is decided there.
- **A grey button** says why it waits when you point at it. A Judge's right click
  goes ahead anyway, or opens the board that changes how the fighter stands.
- **Pay the months**, on **School → Money**, is grey until something is owed: a month
  has begun since the last payment, and it costs something. It takes the upkeep, the wages and a visiting healer's fee
  from the keeper's purse.

A fighter's wins, losses and nickname stay with the character, and show on the
bill of any games it enters. Every coin that moves is a row in the school's
ledger. With nobody keeping the school, or with **Run a gladiator school by
press** off (Settings tab → Game Settings → ACKS Extras → **Automations**), coin
is moved by hand and you say how each throw went.

A school kept on a place by an older version becomes a faction seated there when
a Judge opens the world. Nothing it held is lost.

## Ask the crowd and sponsor games

A place's games may ask the crowd what becomes of a beaten fighter, and anybody
you allow may pay for games to be held. The town of these steps has a contest
on its bill, a school with two fighters, and a sponsor named.

1. Open the **People → Games** tab. Press **Open the games**. Right-click **Decide the bout**.
   Pick **Reed** under **Winner**. Press **Roll once**. You see **Ask the crowd**.
2. Press **Ask the crowd**. Pick **Spared** under **Verdict**. Press **Decide**.
   The chat shows **The crowd's verdict**.
3. Press **Sponsor games**. Type `500` under **Budget (gp)**. Press **Let the schools choose**.
   You see **Flint**.
4. Press **Pay and add the contests**. The chat shows **Games announced, contests: 1**.

**Set up the games**, in the same section of the place's sheet, holds the
figures. On its **Contests** tab each way to fight says what becomes of the
loser: nothing more, the crowd decides, or a fight to the death. On its **Crowd**
tab you drop a table of your own for the crowd, say what each of its results
means, and type what moves the throw. On its **Sponsors** tab you type what
putting games on costs and say whether characters may sponsor them. Whoever
plays the ruler always may. All of it is blank until you type it (AXIOMS 4).

- **Ask the crowd** rolls on your table and posts everything that moved the
  throw. A right click changes the figures or names the verdict; without a table
  you are asked for it. Where the crowd cannot decide, a player who sponsored
  the contest may spare or slay the fighter; otherwise the crowd is asked again
  at once, and a second time undecided spares the fighter with a mocking name.
  One **Slain in shame** also costs its school the rent, which goes back to the
  sponsor. A fighter already marked dead is not asked about.
- **A nickname** is asked for when a fighter earns one: from the crowd, by beating
  someone with a name of praise while having none, or where you tick **The winner
  earned a nickname** (right click on **Decide the bout**). It takes the place of
  the one held before, and shows on the bill of any games the fighter enters.
- **Experience** goes to a character or henchman who wins, by the beaten side's
  Hit Dice (RR 310) or, set on the **Crowd** tab, by its worth in gold. A right
  click on **Decide the bout** shows the sum first and lets you change it.
- **Let the schools choose** shares the budget out by how many fighters each of
  the town's schools has, and pairs those of like worth. **Add a contest** on the **Contests** tab takes
  anybody: a school's fighter, any character or creature, or so many prisoners.
- **What does not fit the custom** is marked and refuses nothing.
- **Pay and add the contests** takes the coin from the sponsor and puts the
  contests on the bill. The schools get their rent as each is decided, and a
  contest taken off before it is fought hands its part back. The domain that
  holds the town counts the cost among its festivals that month.

## Who is common here

A market can disagree with the book about who is common here. On **Hire →
Offered here → Classes** each class has its rarity in this place, and a search
for that class rolls on the one you picked. A university town where mages are
easy to find is one row.

A class set to **Not here** is never offered: a candidate whose class roll
lands on it rolls again, and its row on every board is grey. A class dropped
there that the tables do not list is found only in this place, and so is a troop
or a specialist dropped on its page. A class you name yourself under **Put
someone up for hire** is still placed.

The place's **Demographics** list the cultures the people here come from. A
candidate's culture is drawn from the listed cultures of their class's race,
weighted as you set them; a race with none of its cultures listed draws from
all of them. Who holds the town can matter too: see
[what standing does](factions.md#what-standing-does).

## Macros

The **ACKS Extras Macros** compendium (Compendium Packs sidebar tab) carries
**Open Storage Manager**, which opens the manager, and **My Stored Goods**,
which opens your character's sheet on its Storage tab. **Edited Rules Tables
(GM)** and **Missing Rules Tables (GM)** list the rules tables this world has
edited and those it does not hold yet.

## Common problems

**The market tabs aren't there.** The place has no market. Markets are
opt-in per place: **Add a market** is on the place sheet's Settings tab.

**The breadcrumb stops short.** A parent points at a place you cannot see, or
one in an unloaded compendium. The chain renders as far as it resolves.

**Taking goods back isn't offered.** The goods are attributed to a character you
do not own. The place's owner can reassign attribution with **Reassign owner** in the storage manager.

**"Nothing was moved."** The stack you picked is empty. A balance in the system's
bank figure is not coin anyone carries; it is moved out at the next world load.

**"… carries no goods, so nothing can be handed to it."** The sheet you dropped
something on lists no goods — an organisation, a party, or a hired unit for
anything but coin — so nothing there could show it again. Nothing was moved
or copied. Whoever is to carry it takes the drop, and so does a place.

**"A GM must be connected for that."** The payment, deposit or withdrawal
touches a place your seat cannot write to, and the Judge's seat carries those
out. Nothing was taken; try again once the Judge is connected.

**My character has no vault.** Deleting one does not regenerate it; a GM makes a
new one ([above](#give-a-character-a-vault)).
