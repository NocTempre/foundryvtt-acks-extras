# Item Markets

Buy and sell equipment at any settlement with a market, at ACKS II
availability and prices — with merchant imports, commissions, directed
searches, the magic-item market, mercantile ventures, market research, and
the goods and demand a settlement trades in.

## Setup

- Every number the market applies is imported from your books: equipment
  availability, market characteristics, magic-item transactions, wages and
  construction, and the market chapter's prose figures. They are the importer's
  Rules tables (Settings tab → Game Settings → ACKS II — Extras → **Manage
  imports**, or the **Import Everything (GM)** and **Reimport One Shelf (GM)**
  macros in the **ACKS Extras Macros** compendium). An action whose table is
  missing is refused, quietly, with no message.
- The same step imports **merchandise**: each trade good is a Merchandise Item
  in a compendium the importer makes. A world Item of the same key overrides it.
- A place needs [a market](location.md#add-a-market), or both are made at once
  ([Make a market](#make-a-market)).

### Choose the shop sources

The sources are the world's items and each Item compendium, each with how many
priced items it holds, and only the Judge chooses them. Every source is in until
unticked, so a compendium a module adds later stocks the shops at once. The
exception is the Judge's library shelves of adventure books, made now or later:
those start unticked.

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Press **Choose sources**.
3. Untick **World items (sidebar)**.

   ![](../releases/v11.12.0/markets-shop-sources.png)

   *Shop sources with one source left out.*

4. Press **Save**.

### Split the table into market parties

Each party has its own caps at a market; with none set up the whole table is one
party. A party takes a name and its ticked members, kept when saved.

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Press **Configure parties**.
3. Press **Add party**. You see **Save**.

## Make a market

**Acting as** shows once the world holds a character to act as.

1. Open the **Actors** sidebar tab. Press **New market**.
2. Pick **IV** under **Market class override**.
3. Open the **Trade** tab. You see **Acting as**.

With no override the class derives from the place's urban families. **Ventures**
is the tab for mercantile ventures.

## Acting as

Every action on a market's Trade and Ventures tabs is taken as one character,
one choice for both tabs, remembered on that client. A player chooses among the
characters they own; the Judge among the player characters and their own.
Orders, searches and ventures show to the party that made them; the Judge sees
every party's, labelled, with a block per party of what it believes about demand
and where its venture stands. On a market's sheet, with a character of your own
in place of Marcus:

1. Open the **Trade** tab. Pick **Marcus** under **Acting as**.

## Buying and selling

The Trade tab lists every priced item in the sources the shops stock from, with
live availability: so many per month per party at this market's class, scarce
goods as a percent chance your merchants find one. Goods this market has none of
are left out until asked for. Goods are sorted by cost or name, and an item's
name opens a window with its picture, weight and description.

### Find something in the shop

On the market's sheet, with an item of your own in place of Tarn lantern:

1. Open the **Trade** tab. Type `Tarn` under **Search goods…**. Tick **Show out of stock**.
2. Press **Tarn lantern**. You see **Tarn lantern**.

- Each price has the buyer's Bargaining in it, magic items included (RR 40).
- A row's buy button opens the purchase window: quantity, an optional merchant
  Bargaining profile (GM), and for a large party the dedicated shopping day (RR
  124). Countable gear merges, so thirty swords arrive as thirty swords to hand
  out. What arrives is the item the row lists, from its own source.
- Selling offers your own priced goods at their condition-reduced value; sold
  goods leave play.
- A market buys only so many magic items of each rarity in a month (TT 27). The
  **Sales** tab shows what is left of each, for every covenant together, and what
  yours sold.
- **Spend a search day** spends another dedicated day looking: your party's caps
  rise by one base increment and scarce goods get a fresh look.

For what the market cannot supply:

- **Import it**, in the purchase window: a merchant sources it from a local or a
  regional hub, paid up front; the wait and the risk of loss in transit are
  rolled for you (RR 124).
- **Post a directed search** (the binoculars on the row): the merchant keeps
  looking each market month and holds a find for you.
- **Commission it** (the hammer on the row): a craftsman builds it at their
  construction rate, wages up front, delivery on completion. Never a magic item.

Masterwork gear appears only where the Judge switches the **Masterwork contact**
on (Settings tab). The gate reads the masterwork tier the equipment sheet writes.

## Coin at a market

A market deals where it stands. What you buy, import or commission there is
paid with coin you have **on hand or keep at that market**, drawn in the
order your sheet states
([where coin is paid from](character-sheet.md#where-coin-is-paid-from-and-where-it-lands)).
Coin kept anywhere else — a vault, a bank in another quarter — does not reach
the counter: fetch it, or leave it at the market first. That holds whatever
the world's setting for paying with coin kept elsewhere says
([location storage](location.md#paying-with-coin-kept-elsewhere)), and it is
what keeps carrying coin across a city a decision somebody has to make.

A purchase that coin cannot cover is refused with **Not enough coin on hand
or kept at this market**, and nothing moves. What a sale earns you, and what
the changer hands back, lands where your sheet says arriving coin goes when
that is on hand or at this market, and is carried loose otherwise. A venture's
tolls, bribes, purchases and proceeds follow the same rule at the market they
happen in.

### Leave coin at a market

Coin left at a market is listed there under its owner's name, and a coin row
dragged onto the place lands the same way. On the market's sheet, with a
character of your own who carries Gold:

1. Open the **Place → Storage** tab. Press **Hold goods here**. Press **Leave something here**.
2. Pick **Marcus** under **From**. Tick **Gold**. Press **Leave it here**. You see **Gold**.

   ![](../releases/v10.1.0/markets-coin.png)

   *A market's Storage tab: the coin one character keeps there, which their
   purchases at this market draw on.*

## Being at the market

A market deals with a character who can reach it, the way any place is
reached ([being somewhere](location.md#be-somewhere-to-leave-something-there)).
A player's purchase, sale, import order, commission, venture day or exchange
for a character who cannot is refused before anything is rolled, and nothing
moves. Where the market is on a map, the refusal names the character, the map
and the market. A market that is on no map is reached by a claim on it:
the character has it pinned, or they or somebody they march with hold it.

A control that a market's rule refuses is grey, with the reason beside it or on
hover. The Judge's right click on it does it anyway, and the receipt and the
history are marked **By hand**. What isn't there cannot be passed: coin a purse
lacks, or goods already gone.

## Changing coin

A market's changer turns one denomination into another at face value. It is a
market's service rather than a party's, so it is refused where no market stands,
and the place's owner can set the exchange to derived, market or none on the
location sheet's Settings tab. A player's exchange is carried out on the Judge's
seat, so coin moves only when both sides of it do. On the market's sheet:

1. Open the **Trade** tab. Pick **Marcus** under **Acting as**. Press **Change coin**.
2. Type `1` under **How many coins**. Pick **Silver (10 cp)** under **Into**. Press **Confirm**.

## Magic items

The GM marks an item magical, with its kind, rarity, apparent value and base
cost, in the magic panel on the equipment sheet's Construction tab.
Unidentified items trade at apparent value. Identification (JJ 130) runs through
any qualified character or henchman; what a fully identified item sells and buys
for is the book's (JJ 131). A magic item is banded on the magic grid, never the
equipment one. One sold to a market stays on its shelf, a **held** row on the
Trade tab, and can be bought back.

- The Trade tab's **Magic items** shelf rolls what the market has for sale, with
  unsold items staying or going when the month turns. The shop then lists only
  what was rolled (TT 27) and what was sold to it.
- Other goods with only a chance of being in town (RR 124) are rolled one by one
  as they are bought, or all at once with **Ask for scarce goods**.

## Merchandise

A Merchandise Item is one trade good: its price per stone and price step, the
daily stones on offer by market class, the settlement age and terrain columns
that move its demand, the peoples that want it, its band on the
random-merchandise tables, and the item kinds it stands for. The importer fills
these from your books (RR 374, JJ 202). One you make as a world Item, or a world
Item with an imported good's key, takes part in every roll and window like a
printed one. **Aliases** name the older or setting-book goods it stands for; a
setting-book import translates through them first.

### Make a good of your own

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Tarn salt` under **Name**. Pick **Merchandise** under **Type**.
3. Press **Create Item**. You see **Merchandise: Tarn salt**.
4. Type `tarnSalt` under **Key**.

   ![](../releases/v9.2.0/markets-merchandise.png)

   *A Merchandise Item the Judge made: its key, its tier and container, and what
   each market class offers.*

A good with no key is on no market's list.

## Demand

A market's demand modifier per good is the **base** the Demand Generator or a
book wrote, and what each trade route moves it by, kept apart so that a route
taken away takes only its own part. The Judge's **pins** win over both. **Players see demand** (Settings tab) is the Judge
switch that shows players the true modifiers rather than only what their party
believes.

### Set a good's demand

The Judge types, steps, pins or unpins a figure, and a blank field clears it. On the
market's sheet, with a good of your own in place of Tarn salt:

1. Open the **Trade → Ventures** tab. Press **Demand**.
2. Type `2` under **Set demand for Tarn salt**.

   ![](../releases/v9.2.0/markets-demand-generator.png)

   *The Demand desk: a good's demand, set by hand.*

The Judge's **Demand Generator**, in the Ventures tab's Demand view, builds the
base from the settlement's age, water, biome, elevation, land revenue and
peoples (JJ Ch6 Step 7 A–D), with the imported tables. Every good's roll and
total is shown before anything is written; Apply replaces the base and leaves
pins alone, and a base you typed or a book imported asks before it is replaced.
The inputs and rolls are kept for the next visit.

### Draw a trade route

A trade route between two markets draws their demand together (JJ 203). It
follows the road or river drawn between their tokens, and its miles are read
along the bends. On the sheet of a market with Old harbor on the same map and a
road between them:

1. Open the **Trade → Ventures** tab. Press **Demand**. Press **New route**.
   You see **Trade routes**.
2. Open the **Actors** sidebar tab. Drag **Old harbor** from the sidebar onto
   **Drop a market**. You see **Ways between them**.
3. Press **Add route**. You see **Shift**.

A way is offered for each road and river that joins the two. Where it passes
another market it adds a route for each stretch, and the whole way is grey: the
Judge can still pick it with a right click. Where nothing is drawn the line is
dotted and straight, and the miles are typed.

**Road and water are two ways.** Where a road runs beside a river, each gets its
own route and neither lies on the other. A town may stand up to a space and a
half off its river or shore.

**One route to each stretch.** Two markets further apart trade over the routes
between them, where both are in range by the whole distance. **All routes** lists
these when you press **Through others**, and a change to one holds for the whole
way. A route that lies on others says so: **Part it there** puts the routes
between neighbors in its place.

**Find what is missing.** On **All routes** the Judge can press **Find routes on
this map**. It lists every road and river between two neighboring markets that
has no route yet, each checked, and adds those you leave checked. One marked
over its range moves nothing until you keep it.

**Already in the printed demand** is checked at first on a route between two
markets whose demand came from a book. It moves nothing until you uncheck it.

**The window warns and the Judge decides.** A route longer than either market's
range is added by **Add anyway**; one that is out of range later, because a class
changed, moves nothing until **Keep it anyway**. A route that is already there
can be opened or made again.

**Demand** has a good on each row: the market's own figure, what this route
moves it by, and what it comes to. The Judge can type over the first two, and a
figure typed over shows gold hands, which put the worked one back. **Traffic** shows who
trades over the route this month and how much each covenant moves.

**Steady route** is another thing: one trader's regular business over those routes
(RR 41). It moves no demand, and may run from any market to any other, past those
between. It takes the trader, two markets they have been in, and a good for each. Its line shows the trader's picture on every
stretch it uses. The number of routes and the impact come from the trader's level,
the price steps from the book, and the Judge can type over each.

The same routes are on the map: **Trade routes** in the
[Map modes](battlemap.md#map-modes) window. A player opens their trader's window
from **Trade → Holdings** on the character's sheet, and sees the markets the trader has
been in and the demand their own reports tell of. The **Trade Routes (GM)**
macro in the *ACKS Extras Macros* compendium opens the world's without a market;
**Market Parties (GM)** and **Shop Sources (GM)**, beside it, open those two
settings.

## Market research

An assessment (below) writes a **market report**: the market, when, who
assessed, and the modifiers learned. Reports are Items kept in a trade house, a
location actor the module makes on first use, and stamped to the assessor. A
market's own Ventures tab lists the reports held about it. A false assessment is
a report whose figures the Judge supplies; only the Judge's copy says so.
On the report the Judge also adds a good, by the socket under its list, and
takes one off by its X.

### Show a character's Trade tab

A character with Bargaining, Mercantile Network, a merchant profession or a
report of their own has a **Trade** tab, and no other character shows one. On
the sheet of a character who has none:

1. Press **Toggle Controls**. Press **Trader: off (press to show the Trade tab)**.
2. Open the **Gear → Trade** tab.

   ![](../releases/v9.2.0/markets-trader-tab.png)

   *A trader's Trade tab.*

The tab's four views are **This month** (what waits on the trader at every
market, counted on the tab), **Holdings**, **Ledger** and **Research**, which
lists the party's reports by market, sets two markets side by side on believed
demand only, and holds the **Trader** chip that turns the tab off again. A report can be opened and annotated, given to another character of
the party, or discarded.

**A partial assessment leaves the choice to the trader, and the Judge answers
it.** A partial result of **Assess supply & demand** leaves the report holding a
number of picks, chosen on the report's sheet (RR ch. 8, Assessing Supply and
Demand). Every chosen good reads "Awaiting the Judge" until the Judge answers,
then shows its modifier; a false result asks the same choice and reads the same
at both stages. The Judge gets a whispered card when a good is chosen. On the
report's sheet, "Answer from the market" fills a partial report from the
market's demand; on a false report the Judge types each figure, and clearing
one returns the good to waiting. A result that asks for expertise fills in the
goods the trader's trades name, and the Judge adds the others they cover (RR 373). The assessment card links the report.

### Read a partial report

On the sheet of a report with a good chosen and not yet answered:

1. You see **Awaiting the Judge**.

   ![](../releases/v11.4.0/markets-partial-assessment.png)

   *A partial report on the Judge's seat: two goods answered, one waiting.*

## Setting-book market profiles

Importing a setting book that prints a regional demand grid and domain
records (AX3) gives each market its class, urban families and base demand.
AX3 holds the whole region's figures, so import the equipment tables of RR
first, then AX3, then the adventures you run. One fort AX3's grid leaves out
takes its demand from AX1; its class is in AX5 and AX6, which are switched off,
so set it by hand on the place's sheet, under **Market → Size and coin**. JJ alone gives the
larger towns their class and families and no demand.
A market the book gives no other entry becomes a location of its own; its
printed name arrives with the import. Older-edition goods translate to your
merchandise through the Judge's aliases first, then the module's map. A good
that translates nowhere is left out and named in a warning after the import;
that name
added to a merchandise item's **Aliases** brings it in on the next import. A class, family count or
base you already set is kept, and a re-import refreshes only what the same
page wrote.

## Mercantile ventures

Ventures run from a market's **Ventures** tab, one dedicated activity a day for
each trader. Its answer comes once its hours have passed (RR 373), and the next
starts the day after. They read the Mercantile rules tables. The top of the tab shows
how your venture stands and **Needs you now**: the answers, bills and trips
waiting. Below, **Goods** has a row for each good, and picking one opens its
trade above the table; **Carriage**, **Investments and loans**, **Demand** and
**Ledger** are the other views. A right click on a day or a trade opens its figures first.

- **Enter the market** declares what the party brings to the gate.
  - **What you bring** is cargo capacity, vehicles included
    ([Taking it to market](vehicles.md#taking-it-to-market)), and the **Goods at
    the gate**: every merchandise load carried by party members at the market or
    aboard each vehicle brought, and treasure or gear with a merchandise type,
    which goes in only when marked **Brought to sell**. Anything without a
    merchandise type is not listed and not charged.
  - **What the gate takes.** The toll falls on capacity, loaded or empty, and
    market impact is fixed from the imported baselines (RR 371). The tariff (RR
    372) falls on every load of your own and each good brought to sell, at the rate
    your book prints for the market's class on each good's base price; a good
    marked exempt on its merchandise sheet pays nothing. Every charge is shown before you
    confirm, good by good under **What the gate counts**, and the trader pays it all in one payment.
    A market can instead charge its city's own toll and duty (the **Gate toll**
    switch on its Settings tab, the owner's on a hand-made market and the
    Judge's on an imported one): each is thrown once at the gate from your
    import's tables and shown as the span the throw can come to.
  - **No charge.** A member at the market who rules its domain pays neither. A
    good marked **Smuggled** pays no tariff, and a party that sneaks in pays no
    toll and smuggles everything it brings. Either way the Judge is told what
    came in. **Throw to smuggle** on that card throws the smuggler's Sneaking
    (RR 362, 365); a right click first asks who smuggles, the days of planning
    left undone, the shares over their limit, whether one kind of good was
    chosen and whether the smuggler never lay low after the last one. The result goes to the Judge and the trader. When the smuggler is
    caught, **Take the goods** takes them from whoever carries them, and only when the
    Judge presses it. A load that is **Not moved** is not held back from sale:
    that is the Judge's to say.
  - **As the party or separately** (RR ch. 8, Entering the Market, Parties). A
    party of more than one chooses. Separately, each character posts an entry of
    their own, with their own vehicles, goods and toll, trades in a venture of
    their own, and is shown the maximum market impact each then gets. Once one
    enters separately, the rest can only enter separately that month, until
    everyone has left. A vehicle goes through the gate once a month.
  - **Moorage and stabling** (RR 372). One choice covers the whole entry: a
    berth and stables, or anchoring and pasturing outside. Each wagon or cart
    keeps how it was last stabled, loose animals are counted by kind, and the
    day's fee is shown. It is paid on leaving, for every day stayed, the first
    and last included. A stay still running when a month ends is paid to that
    day and counted afresh from there. Sneaking in does not escape it; the domain's ruler stays free. Until the Mercantile rules tables are
    imported, an entry with anything to stable is refused.
  - **Judge's options.** With **Randomize the market tariff** (Settings tab →
    Game Settings → ACKS II — Extras → Automations) the tariff is thrown at each entry, from
    the Rules tables' dice, and the form shows its span. The module charges nothing the book does not; a
    bribe at the gate or a guild fee is a world script (below).

- **Assess supply & demand** opens the influence page against the market: your
  Charisma, a tone proficiency, a bribe (RR 287) and your reaction effects set
  the Judge's throw against the imported bands, which decides how many demand
  modifiers you learn, and whether they are true; what you learn lands as a
  market report (RR 373). The bribe is paid to the market as the day is posted.
  From a player's seat the throw is secret and the player sees `???`.
- **Solicit**, on a good's row in Goods, opens base stones × impact to trade
  and reveals the month's price (rolled once per type per month). The Judge can
  roll or type it earlier with the die beside the price (RR 375). Scarce goods
  may open less than a stone a day. That cannot be traded yet (RR 373): the row
  reads **Gathering**, and the part adds up with each day you solicit, in later
  months and visits too, until a whole stone is open.
  Under Standing the row says what a day opens, or **Extreme demand only**, and
  the Judge alone also reads what a day opens for such a good. Under Demand,
  **wants** names the market your party's reports say wants the good most, where that
  beats this one, and is a link to the report. A day that comes to nothing
  posts a card with the reason to the trader and the Judge.
- **Trade**, on a solicited good you have picked, takes buy or sell, the stones and the
  hold. A sale shows what the goods cost and the profit (RR 424). **Haggle** first for a better price (RR 376): what comes of it (a step
  on the price, a concession to accept or decline, more talk, no more talk, or
  a merchant who will not deal) stands for that character and good until the
  month turns. The Judge can adjust the roll, and clear what stands with the x.
  A grey button says on hover why it can't be pressed; the Judge's right click
  does it anyway.
- **Leave the market** when you are done, or to declare again: you pay your
  stay, the toll and tariff stay with the gate, whole stones you solicited
  close, and your party's days still queued are withdrawn. Leaving is refused
  while your purse cannot cover the stay. Entering again pays the gate again. The Judge
  can type what the stay costs with a right click. A caravan that sets out leaves for
  you (below).
- **A visit that runs past the month's end goes on.** The party is still in the
  market when the new month begins and pays no second toll. Whole stones
  solicited last month have lapsed and the prices are new. It does not go on for a trader
  who has since entered another market, or who is no longer within reach of this
  one. The **Automations** switch **Carry a visit on when the month turns** turns
  this off: then the party enters again each month.

### A trade route, month after month

The whole trade of a venturer runs through this one tab, market by market:
buy, load, leave, travel, enter, deliver and sell.

**The steady route is the venturer's own.** On the character's sheet, **Trade tab
→ Holdings** lists the **Steady trade routes**. Each names its two markets and
the good it carries at each (RR 41), and a good shows a **Route** mark in Goods
at its own market. The Judge can give one to any character; a player's needs the power.

**A caravan carries the visit along.** **Set out**, on the Caravan page of the
**Trade routes** window, leaves the market for those who go: their stay is paid,
their queued days are withdrawn, and a card says what was done. The visit goes on
for whoever of the covenant stays at the market. The Judge's right click on
**Set out** first asks whether they leave and what the stay costs. As with leaving, a
player's caravan waits while goods are still being loaded or a purse is short. When the caravan has
arrived, the toll's name on the **Log** page opens the market it came to, on the
form to enter, filled in with the caravan's trader, people and wagons. Each can be
unticked, and the gold button fills them in again. Nothing is paid before the
trader enters. The **Automations** switches **Setting out leaves the market** and
**A caravan fills in the gate** turn these off.

**Goods are handled before they leave.** A purchase, a sale and a shipper's cargo
each take time to load or unload (RR 377, 382), and a player cannot leave the
market until it is done. **Needs you now** asks **Who watches the goods**. A lot
handled to the end with nobody named goes to the Judge, who sees **Goods handled
with nobody watching** there: **Roll the loss** throws the dice your Mercantile
rules print, a right click opens the dice or takes a typed percent, and **Nothing
lost** lets it go. What is lost comes out of the hold or off the price; the card
says what had already been moved elsewhere, for the Judge to settle. For a
shipper's cargo the card says how much is missing, and the claim is the Judge's.

**Carriage** is cargo and passengers taken along for a fee (RR 378-382). A trip is
announced, a day is spent asking for each kind, a contract is thrown for what
they offer, and the load is taken on for part of its fee. A charter takes the
whole caravan. Shippers' cargo is listed at the gate and pays no tariff; it can be
smuggled too, and what the Judge takes from a smuggler who is caught earns nothing more. Passengers can be
bought food for the days of travel as they come aboard. The rest is paid on
**Deliver**, once the carrier has entered the market the trip goes to. The next
trip opens filled in from the last one, the other way about, or from the steady
route. Miles come from the Judge's trade route between the two markets, or from the
road or river drawn between their markers on one map, or from the straight line,
and can be typed over.

### Announce a trip

On the **Ventures** tab of the market you leave from, with Marcus's token at it
and Old harbor marked on the same map, four squares of 6 miles away:

1. Press **Carriage**. Press **Announce a trip**. You see **Announce a trip from Old ford**.
2. Pick **Old harbor (24 mi.)** under **Market**. Type `7` under **Days until it
   leaves**.
3. Open the **Impact** tab. Tick **Roads, rivers and coast all the way**. Press
   **Announce a trip**. You see **Trip to Old harbor**.

**Adding your own gate charges.** A house rule goes in a world script that runs
on every client: a module of your own, or a script macro run at startup. It
listens on `acksExtras.marketGateQuote`, which runs whenever the gate quotes, in
the entry form's preview and again at payment, so a handler must give the same
answer every time. It pushes charges onto `quote.extra`, in copper; the trader
pays them with the rest, the form lists each and the ledger records it.

```js
Hooks.on("acksExtras.marketGateQuote", (quote, { location }) => {
  if (location.name === "Example Port" && !quote.sneaked) quote.extra.push({ label: "Harbor watch", cp: 500 });
});
```

The quote holds what is assessed (`loads`) and what is smuggled (`smuggled`),
the book's charges (`tollCp`, `tariff`) and the `privilege` or `sneaked` that
waived them; the second argument also says whether the trader enters
`separately`. The stay is `quote.stay`, with its `lines` and `cpPerDay`, the
day's fee in copper, which a handler may set. The same functions are on
`acksExtras.markets.gate`, the stay's on `acksExtras.markets.stay`.

**A mercantile network counts in a market its holder has visited before.** On a
venture each solicitation reads the goods of a market class larger or with more
market impact, whichever opens more, good by good, and the entry form lets the
trader choose one for the visit. Tolls and the month's prices never move (RR ch.
8, Entering the Market). The days of one stay are one visit; an entry, a hire or
a purchase counts, and the Judge's switch on the Trade tab marks a market known.

The queue under the buttons lists your party's days still to resolve. The same
trader cannot queue the same day twice; a queued day can be withdrawn by the
Judge or the posting trader's owner, and nothing paid for it comes back. A day
whose table is not imported is logged as failed and posts nothing. Merchandise
loads ride in the hold they were bought into, packs or vehicle, one stone per
unit.

## Trade history

**Trade history** on a market's **Trade → Sales** tab lists what your own traders did there,
newest first, with each row's coin and the net; the Judge sees every trader's
rows. A character's **Trade tab → Ledger** has the same a month at a time, across
every market. There the Judge begins a **venture**: who owns it, who ran it, the
month's profit and each member's experience (RR 423-424), all editable until the
month is closed. A false assessment is listed as partial.

## The clock

Imports, commissions, searches and venture days resolve when world time
advances (any worldTime clock), on the GM's client. What came due while no Judge
was connected is settled by hand. On the market's sheet:

1. Open the **Hire → Boards** tab. Press **Catch up**.

While a Judge is connected, a market's own lists (its log, goods ledger, import
orders, commissions, searches and venture days) are written on the Judge's seat,
one market at a time in the order the seats asked, so two seats working one
market do not undo each other.
