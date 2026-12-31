# Hiring henchmen and hirelings

Recruitment runs off a **place with a market**. Each player has one hiring board
there, which says whom they are looking for, the market rolls what turns up, and
you make a hiring throw against the people it found.

## Look for hirelings

On the sheet of a place with a market ([Add a market](location.md#add-a-market)):

1. Open the **Hire → Boards** tab. Press **A board for someone else**. Type `Harbor watch` under **Whose board**. Press **Open the board**. You see **Harbor watch's board in Riverside**. Open the **Wanted** tab.
2. Open the **Actors** sidebar tab. Drag **Marcus** from the sidebar onto **Drop the character who hires**. You see **Marcus**.
3. Open the **Henchmen** tab. Press **Any** on **Henchmen of every kind**. You see **Week 1**.

   ![](../releases/v11.4.0/henchmen-network-posting.png)

   *A hiring board: a lit button is a search somebody pays for.*

4. Open the **Wanted** tab. You see **Henchmen of every kind**.
   You see **Week 1**.

   ![](../releases/v1.0.0/henchmen-market.png)

   *What the board is looking for, who hires, and the terms of new searches.*

A player opens their own board by its name on that tab, and their own character
hires on it. The Judge can open any of them, and a board for somebody who plays
no character.

A lit button is a search. It costs its weekly fee (RR 162), paid by whoever
hires, until it is pressed again: the search then stops when the paid week ends.
A right click on a button opens that search's own terms first.

- **Henchmen** looks for anybody, for one level, or for one class at any level or
  one (JJ 118). The hirer's own level caps the level (RR 168).
- **Proficiencies** takes a proficiency dropped on it, sought at a rank, alone or
  in a class (JJ 119).
- **Mercenaries** and **Specialists** look for one kind each.

A grey button cannot be pressed, and pointing at it says why. One with a person
on it can: see [When two boards want the same](#when-two-boards-want-the-same).
The Judge's right click on a button that a rule greys opens that search's terms,
and **Pay and search** there goes past the rule, marked **By hand**. Where the
tables find nobody, the Judge types the number in town first. **A new search**
decides whether a search for a class or a proficiency finds people at once or
after a month of fees (JJ 119).

### When two boards want the same

A search that another board already pays for costs nothing: one throw, one fee.
Its button is grey with a person on it, and says the name of whoever pays.
Pressed, it waits, and the people found are for hire on both boards, whatever
the first shows to other players. When the one who pays stops, the board that
waited longest takes the search over and pays from the next week. The month's
throw is not made again. A payer whose purse is empty stops too. A search that
takes a month and one that finds people now are thrown differently, so those two
are not shared. **Take over a shared search** (Settings tab → Game Settings →
ACKS II — Extras → Automations) turns that off.

The **Wanted** tab gives two figures for each search: how many of them the town
has, and how many this board's hirer can still hire.

### Say less than the truth

**Level hirelings are told** passes the hirer off as more important than they
are. A henchman hired from that board keeps it on their record, and the loyalty
roll weighs it against the true level (RR 168).

**Uses the mercantile network** reads the market as one class larger where the
hirer holds that power and has been there before (RR ch. 2, Mercantile Network).
The fee is the larger market's, and whoever is found beyond the town's own
people is for that hirer alone.

A location's ownership defaults to OWNER, so players search and hire with no GM
online. A seat that cannot write to the place hands its press to the Judge's
seat.

## Let time pass

Availability belongs to the town, not to you (RR 162): a market rolls a monthly
pool and candidates arrive across weeks 1, 2 and 3 of the world clock. A clock
that moved while no Judge was connected is settled from the location sheet's
**Hire → Boards** tab, and settling twice costs nothing. On the same sheet:

1. Open the **Hire → Boards** tab. Press **Catch up**.

Whom a search for a class or a proficiency finds is for hire at once and for the
whole month, on the boards that made it. One set to **Takes a month** throws
after a month of fees.

## Hire someone

- A candidate's handshake, **Attempt to recruit (Reaction to Hiring Offer)**, is
  on the location sheet's **Henchmen**, **Mercenaries** and **Specialists**
  tabs. The throw window shows every modifier that applies, the situational ones
  as toggles. On success the candidate becomes an actor owned by whoever owns
  the employer. Until then candidates are plain records. The handshake is grey,
  with the reason on hover, where an offer would be refused. The Judge's right
  click on it makes one all the same where a rule stands against it, as slander,
  another's network find or the henchman limit where the world enforces it. That
  hire is marked **By hand**.
- The results of the throw, and what earlier refusals and slander take off it,
  come from the Revised Rulebook's imported tables (RR 162). Until then the
  hiring page and the window do not roll.

- The signing bonus is priced on the wage the hire will be paid: the wage the
  hireling states, else, for a henchman, the wage table's for their level. A
  mercenary or specialist with no wage set is offered no bonus.
- A bulk mercenary or specialist row asks how many heads the offer goes to, and
  each head rolls its own reaction (RR 162). Heads that answered alike become a
  row of their own, so a later offer to those who refused carries their penalty.
  Those who accept join as one hireling of that count, paid the signing bonus
  per head.

### Place an NPC yourself

An NPC placed by hand is a special hire, which a seat that owns both the place
and the actor can make. On the same sheet, with an NPC of your own in place of
Old Bet:

1. Open the **Hire → Found for you** tab. Open the **Actors** sidebar tab.
2. Drag **Old Bet** from the sidebar onto the window. You see **Old Bet**.

### Make someone an offer

With Old Bet a specialist whose sheet sets no wage, and Marcus the one hiring:

1. Press **Attempt to recruit (Reaction to Hiring Offer)** on **Old Bet**. Pick **Marcus** under **Hiring character**. Press **Confirm**. You see **Signing bonus**.

   ![](../releases/v11.3.0/henchmen-offer-no-wage.png)

   *An offer to a specialist whose sheet sets no wage: the signing bonus offers
   None alone.*

### Make an offer to part of a row

On the sheet of a place whose market has mercenaries, with a troop of your own
in place of Reed pikes:

1. Open the **Hire → Mercenaries** tab. Press **Attempt to recruit (Reaction to Hiring Offer)** on **Reed pikes**. Pick **Marcus** under **Hiring character**. Press **Confirm**.
2. Type `12` under **Heads offered (of 24)**.

   ![](../releases/v11.4.0/henchmen-bulk-offer.png)

   *Half of a row of two dozen is made the offer.*

### Hire a unit as a group

**Hire as Group** on the location sheet's **Mercenaries** tab assembles troops
into one mercenary company, in the window **Hire a Unit as a Group**.

- **Company** picks the card the troops join: **New company**, which takes a
  **Name**, one of the employer's companies, or a platoon card inside one.
- Each troop type is a line with its **Kind** (**Regular**, **Veteran**,
  **Elite** or **Elite marine**), a count, **/ n** for all the market holds, and
  **+** for another line sharing its heads. Only the Judge's seat takes elite
  troops and marines. The veteran count is held to the employer's share (RR 430):
  past it, **Hire the unit** is grey, and the Judge's right click hires them.
- **Officer (optional)** offers the employer, the employer's hired characters
  who can lead, and the market's officers, never a marshal.
- **Hire the unit** rolls the Reaction to Hiring Offer (RR 162) for every head.
  The first answers on a hosted page, which then closes, and the rest from it.
  Acceptances join the stack, élan heads on a line of their own, each paid the
  signing bonus; refusals stay on the market. Only the Judge's seat has **No roll**.

On the sheet of a place whose market has mercenaries, as the Judge:

1. Open the **Hire → Mercenaries** tab. Press **Hire as Group**. Pick **Marcus** under **Hiring character**. Press **Confirm**.
2. Type `24` under **Count: Reed pikes**.

   ![](../releases/v2026.11.30.1/henchmen-hire-group.png)

   *A new company, with every pike the market holds in it.*

3. Tick **No roll**. Press **Hire the unit**. The chat shows **Marcus's Company**.

### Look the company over

Each hired body arrives with its row's gear, and **Kits…** on the group sheet
opens the Kits window. With no import the troops arrive bare. On the company's
group sheet (Actors sidebar tab → the company):

1. You see **Reed pikes**.

   ![](../releases/v2026.11.30.1/henchmen-company.png)

   *The company's sheet: one row to a kind of troop.*

What the sheet holds for a hired company:

- A hired stack's row gives its kind and wage per body, or "—" where the table
  is not imported. The Judge's **Kind** button sets troop type and kind.
- A stack of conscripts shows **Train**, with only trainers you own: the
  employer, a hired character with the Manual of Arms proficiency, or a hired
  marshal. **Begin** charges the employer the table's gold, and a player's count
  is held to the qualifying number and the trainer's room. **Finish** waits for
  the batch's time, **Stop** refunds nothing, and the Judge may go past a problem
  with a warning.

The officer chosen in the window, or dropped on a card's officer line under
**Organisation chart**, sets the card's **Officer's morale** and **Officer's
level** (RR 171). A mercenary officer with no level starts at the rank's level;
a title the page does not print leaves the morale blank. Clearing the line
resets the level to whoever then leads. A company's bodies bill monthly on its
own wage clock, started when it is made, and are paid with the payday.

### Inspect a company

**Inspect**, in the Unit section, asks which trainer you own inspects. The stacks
that trainer can train take the Manual of Arms morale bonus until it lapses. On
the company's sheet, its employer holding Manual of Arms at a rank that trains troops (RR 114):

1. Press **Kind** on **Reed pikes**. Pick **Light Infantry** under **Troop type**. Press **Apply**.
2. Open the **Unit** tab. Press **Inspect**. You see **Inspector**.

   ![](../releases/v2026.11.30.1/henchmen-inspect.png)

3. Press **Inspect**. Open the **Stacks** tab. You see **Inspected**.

## Keep a retinue

The roster shows every hireling with loyalty, morale and wage standing, under
the henchman limit and the month's wage bill; the pills filter it by kind. A
character dropped on it is taken into service. It opens from the **Followers**
tab of the module's character sheet, or the people icon in the system sheet's
window header. On Marcus's sheet, with characters of your own in place of Marcus
and Hedda Crane:

1. Open the **People → Followers** tab. Press **Roster**.
2. Open the **Actors** sidebar tab. Drag **Hedda Crane** from the sidebar onto **Drop a character here to enrol them without a hire**. You see **Hedda Crane**.

   ![](../releases/v11.9.0/henchmen-roster.png)

   *An employer's roster: who is in service and on what terms.*

3. Press **Hedda Crane**. You see **Wage clock**.

The loyalty and obedience throws are the Judge's; a row's other tools are its
owner's. A transfer offers only your own characters and moves the
hireling's ownership with it: the new employer's owners work the row from then
on, and those who owned it through the old one no longer can.

### Record a calamity and dismiss

Falling to 0 hit points, a first day without food and becoming Enervated record
one by themselves, each with a card for the Judge (RR 166). A hireling of the
same employer who fell in the last month ticks the casualties row of the
obedience page (RR 167). A last obedience throw that came out begrudging ticks
its own row of the loyalty page for a month, and the Judge unticks it where the
roll has nothing to do with that journey or dungeon (RR 167).

The card of a hireling who fell holds **Left unrestored**: pressed by the Judge
once the employer could have paid for a restoration and did not, it records the
loss on the employer's other hirelings and hired units, once for that fall (RR
166). Every hireling has a loyalty score, a mercenary and a specialist too; a
unit's is on its own sheet, and one left blank stays blank.

On the roster:

1. Press **Record calamity (secret loyalty roll follows)** on **Hedda Crane**. Type `Missed rations`. Press **Confirm**. The chat shows **Calamity: Hedda Crane**.
2. Press **Dismiss from service** on **Hedda Crane**. Press **Yes**. You see **No hirelings yet**.

### Switch the Followers views

Once the character has a henchman, a hired unit or a monster follower, the tab
offers cards, a tree of who serves whom, and a list by the place each stands on.
On Marcus's sheet:

1. Open the **People → Followers** tab. Press **Org chart**. You see **Hedda Crane**.
2. Press **Locations**. You see **With Marcus**.
3. Press **Cards**.

   ![](../releases/v11.9.0/lib-followers-tab.png)

   *An employer's Followers tab: a card for a henchman, and the month's wages
   above.*

On either of the other views the owner can send a follower out to a place and
recall it. A player never sees a place whose roster marks the group hidden.

### Read a hireling's Service tab

The tab is the same record from the hireling's side: loyalty and its parts,
morale, terms, wage clock, employer, ledger and events, with the Judge's throws
beside it. On Hedda Crane's sheet:

1. Open the **People → Service** tab. You see **Marcus**.

   ![](../releases/v11.9.0/henchmen-service.png)

   *A henchman's Service tab, with the employer's name on it.*

2. Point at **Morale**.

   ![](../releases/v11.10.0/henchmen-service-provenance.png)

   *The morale figure hovered: its parts, the employer's morale power among them.*

The Judge adds permanents (a rescue, a betrayal). The hireling's owner can mark
a ledger entry compensated, here or in the roster, which keeps it on record
without scoring, and restore it; only a Judge lifts or restores a tampering entry. A signing
bonus the employer could not pay stays owed, and the owner can **Pay** or
**Forgive** it. A calamity still owing its loyalty throw marks the tab and the
sheet's in-service chip until the Judge rolls it. Hovering a figure shows where
it came from, with the page. Obedience reads the same score as morale.

### Give hirelings the Follower Card

A hireling opens on the same sheet as any character, and the compact Follower
Card is there if you want it. With the module's sheets a monster opens on the
card whether hired or not, its full stat block behind **Full sheet**, and **Use
full sheet** turns a hireling back. On the roster:

1. Press **Cards for all**.
2. Press **Full sheets for all**.
3. Open the **Actors** sidebar tab. Right-click **Hedda Crane** in the sidebar. Press **Use Follower Card sheet**.

### Use the card

On Hedda Crane's card:

1. Press **Attack**. You see **New Attack**.

   ![](../releases/v11.9.0/lib-follower-card.png)

   *A follower's own card: the band and its tools, then vitals, scores and
   attacks.*

2. Press **Full sheet**.

An added attack or skill is for the table. The card's own figures are kept or
dropped from its header. A starred power also shows on the employer's compact
card of that follower; unstarred, that card shows the six readings, the attacks,
the saves and what is worn, and a red dot after the name while a calamity throw
is owed.

## What powers and the limit are worth

The henchman limit, a hire's base loyalty, the hirelings' morale bonus and the
hiring-offer bonuses read the value the importer located on each power's page,
or an Active Effect the Judge gives the power. A power held with no value is
named where it would apply: on the roster, in the limit refusal, and on the
hiring and obedience pages. The Judge's **Update Abilities** refreshes every
ability in the world, copies on characters included
([abilities](abilities.md#bring-old-abilities-up-to-the-current-import)).

The limit's base arrives with the Rules tables, imported in Getting Started or
by **Rules tables** in the **Reimport One Shelf (GM)** macro (*ACKS Extras
Macros* compendium). Until then no limit is counted. An employer with no
Charisma score, such as a monster leading henchmen, shows no limit and has none
enforced. A hire that goes over the limit is let through with a warning by
default, and a card asks the Judge which of the others leaves (RR 168).

## Wages and coin

On payday the employer's coin leaves their stores in the order their sheet
states ([where coin is paid from](character-sheet.md#where-coin-is-paid-from-and-where-it-lands))
and lands where each hireling receives coin, so the two must be where coin can
pass between them: together, or the hireling on the employer's roster. What
cannot be paid exactly is kept as arrears, and the hireling's history records a
part-payment with what is owed. A refused payment says why and records no
payday.

### Pay wages

A payday pays a month's wage (RR 168) for each whole month gone by since that
hireling was last paid, on the world's clock. On Marcus's sheet, with a month
gone by and Hedda Crane's wage set:

1. Open the **Chat Messages** sidebar tab. The chat shows **Wages due**.

   ![](../releases/v11.12.0/henchmen-wages-due.png)

   *The card the Judge is whispered once for each month an employer owes.*

2. Open the **People → Followers** tab. You see **Pay wages**.

   ![](../releases/v10.1.0/henchmen-wages.png)

   *The Followers tab with a wage due: what is owed is stated beside Pay wages.*

3. Press **Pay wages**.

It is one payday from the Followers tab, the system sheet's Hirelings tab, the
roster or the Judge's wage card. The Followers tab states what is due, and
offers the button only while something is; otherwise it states what the payroll
costs a month and how many days remain. A player who presses it for hirelings
the Judge runs has the payday carried out by the Judge's seat; with no Judge
connected it is refused and no coin moves.

A hireling's coin is theirs to arrange. A full sheet arranges it as any
character's. The Follower Card lists each coin row: a row of more than one
carries scissors that divide a pile off, **Gather coin** folds matching rows
into one, and with more than one place to keep coin it offers **Pay from** and
**Receive into**.

### Give a hired unit coin

A hired unit's sheet keeps coin under **Purse**, where its wage lands. It takes
coin and drags it off like any purse, and refuses any other item. A band of
monsters shows no **Purse** until it holds coin. On a group's sheet, with coin of
your own in place of Tarn silver:

1. Open the **Unit** tab. Pick **Mercenaries** under **Category**. Open the **Purse** tab. Open the **Items** sidebar tab. Drag **Tarn silver** from the sidebar onto the window. You see **Tarn silver**.

   ![](../releases/v10.1.0/lib-group-purse.png)

   *A hired unit's purse, with coin dropped on it.*

A beastman band can be a hired unit, with its employer named on the group sheet
([Name an employer](monsters.md#name-an-employer)). Each body of a generated
stack is billed the monthly wage of its troop type in the Beastman Troops table
(RR p. 441), and a special troop costs that wage plus the elite addition (MM p.
55). The Followers tab, the roster and a payday count them. The wage column
arrives by re-importing the Revised Rulebook, and the elite figures by
re-importing a Monstrous Manual read before them; a stack whose wage is not read
bills nothing. A unit's bill also counts the groups inside it that have no
employer of their own. A market hire joins the employer's mercenary group only,
never a beastman band the employer pays.

## Macros

The **ACKS Extras Macros** compendium (Compendium Packs sidebar tab) carries
five henchmen macros. The first four act on the selected token's actor, or on
your own character when nothing is selected.

- **Loyalty Check (Selected)** and **Obedience Check (Selected)** roll those
  checks for the selected hireling, with its employer's modifiers.
- **Generate Followers (Selected)** opens the followers window. Its classes,
  grants and troop tables come from your Revised Rulebook's rules tables, and
  until they are imported it does not open. The class chosen there has a
  **Troop table** (a player's holds only that class's own); a class that gains
  no troops says so in its place. The card names the die each troop
  type was rolled on, hovering a figure gives its formula, and the pages are
  links under the rows.
- **Recruit Monster (Targeted)** recruits the targeted monster for the selected
  character, as a captive or by an offer; it asks which first.
- **Catch Up Every Market** settles every market as **Catch up** does one (GM
  only). The same happens on its own as the calendar moves.

## Common problems

- **"No market at this place."** The place has no market yet
  ([Add a market](location.md#add-a-market)).
- **Nobody arrived.** Time has not passed, or the month's pool was rolled and
  came up empty. The Judge reads the throw under **Change this search**.
- **A candidate says "reserved".** They accepted with no GM online. The actor is
  created at the next GM connect.
- **A level is grey on the board.** The cap reads the employer's level, or
  the level presented if one was set (RR 168).
- **Two actors appeared for one hire.** Hiring is exactly-once even across
  duplicate GM sockets; this is a bug worth reporting.
