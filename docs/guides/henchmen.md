# Hiring henchmen and hirelings

Recruitment runs off a **place with a market**. You post a paid search, the
market rolls what turns up, and you make a hiring throw against the people it
found.

![](../releases/v1.0.0/henchmen-market.png)

*A market on a location sheet, ready to take a posting.*

## Post a search

Open a location's sheet (Actors sidebar → the place) → **Recruitment** tab →
**Recruitment postings**. The tab is there once the place has a market
([Add a market](location.md#add-a-market)). Choose who posts under **Posting as**
and press a tile to post that kind; press it again to close the post. A
right-click on a tile (or Shift+F10 on a focused one) and **Directed search…**
open the posting window, titled with the place's name; **Post & Roll
Availability** sends it.

Choose what you are looking for under **Searching for**:

- **Adventuring henchmen (general)** — the general post; covers the whole
  henchman market.
- **Henchmen by level** — a paid search like the general one, which a player can
  post for a character they own. Posting it shows a notice that it is this
  module's own narrower search and not one of the book's listed search types;
  the level is capped by the employer's (RR 168).
- **Henchman of a specific class**, optionally at a level — a directed search
  (JJ 118).
- **Henchman with a proficiency** and **Recruit: by class proficiency** —
  also directed; the second adds a class.
- **Mercenaries** / **Specialist** — by troop or specialist type.

Set the **Hiring character**, and the **presented level** if your character is
passing themselves off as more important than they are. A henchman hired from
the posting keeps the presented level on their record, and the loyalty roll
weighs it against the true level (RR 168).

**A mercantile network searches wider.** An employer holding the Mercantile
Network power is offered **Search with the mercantile network** in the
window, ticked where the market is one the holder has visited before
(RR ch. 2, Mercantile Network); the note under it says which. The search fee is the larger market's, and a
general posting adds whoever a search at the larger class finds beyond the
town's pool; those candidates are the holder's alone to see and to hire.

![](../releases/v11.4.0/henchmen-network-posting.png)

**Place an NPC yourself.** Actors sidebar → the place's sheet → **Recruitment**
tab: drop an NPC actor onto the tab and it is listed there as a special hire.
It takes a seat that owns both the place and the actor.

**No GM needs to be online.** A location's ownership defaults to OWNER, so
players can post, process and hire on their own. A seat that cannot write to the
place hands its posting to the Judge's seat instead.

## Let time pass

Availability belongs to the town, not to you (RR 162): a market rolls a monthly
pool and candidates arrive across weeks 1, 2 and 3.

Advance the world clock, or press **Process time** in the location sheet's
header — it is idempotent, so pressing it twice costs nothing. **Advance 1
week** beside it, shown to the Judge and to a seat granted Configure Settings,
moves the clock itself.

**Directed searches behave differently.** A directed result is available
immediately, for the whole month, private to the recruiter, in the Recruitment
tab's directed bucket. A **Commissioned search** rolls after a month of fees.

## Hire someone

Location sheet → **Henchmen** tab (or **Mercenaries** or **Specialists**) → the
handshake on a candidate's row, **Attempt to recruit (Reaction to Hiring
Offer)**.

The throw dialog shows every modifier that applies, with the situational ones as
toggles so you decide what is really in play. Roll, and on success the candidate
becomes a real actor, owned by whoever owns the employer.

The signing bonus on offer is priced on the wage the hire will be paid: the
wage the hireling states, else, for a henchman, the wage table's for their
level. A mercenary or specialist with no wage set is offered no bonus.

![](../releases/v11.3.0/henchmen-offer-no-wage.png)

*An offer to a specialist whose sheet sets no wage: the signing bonus offers
None alone.*

**The throw reads its table from your book.** The Reaction to Hiring Offer's
results, and what each earlier refusal and each slander takes off the roll,
come from the Revised Rulebook's tables once they are imported (RR 162). Until
then the hiring page and the dialog do not roll.

![](../releases/v2026.11.14/henchmen-hiring-table.png)

**A bulk row is offered head by head.** Hire on a mercenary or specialist row
asks how many heads the offer goes to, and each head rolls its own reaction
(RR 162). Heads that answered alike become a row of their own, so the next
offer to those who refused carries their penalty and leaves the rest
untouched. The heads who accept join as one hireling of that count, and the
signing bonus is paid per head.

![](../releases/v11.4.0/henchmen-bulk-offer.png)

**Hire as Group** assembles troops into one mercenary company, from **Location
sheet → Mercenaries tab → Hire as Group**; the window is **Hire a Unit as a Group**.

The **Company** select picks the card the troops join: **New company** (which asks
for a **Name**), one of the employer's companies, or a platoon card inside one.

Each troop type on offer is a line: its **Kind** (**Regular**, **Veteran**,
**Elite**, **Elite marine**), a count with − and +, **/ n** to take what the
market holds, and **+** for another line of that type, sharing its heads. Only
the Judge's seat takes elite troops and marines. A player's veteran count is held
to the employer's share (RR 430); a note under the lines says where it stands.

**Officer (optional)** offers the employer in person, the employer's hired
characters who can lead, and the market's officers. A marshal is not offered.

**Hire the unit** rolls the Reaction to Hiring Offer (RR 162) for every head: the
first on a hosted page, the rest answering from it. Heads who accept join the
stack, élan heads on a line of their own; refusals stay on the market. The signing
bonus tier is paid per head hired. Only the Judge's seat has **No roll**.

![](../releases/v2026.11.30.1/henchmen-hire-group.png)

Each hired body arrives with its row's gear; the **Kits…** button on the group
sheet opens the Kits window. With no import the troops arrive bare.

![](../releases/v2026.11.30.1/henchmen-company.png)

On a hired stack's row in the company's group sheet (Actors sidebar → the company),
a line gives the stack's kind and wage per body, or "—" where the table is not
imported. The Judge's **Kind** button sets the stack's troop type and kind.

A stack of conscripts shows **Train**. The window offers only trainers you own: the
employer, a hired character with the Manual of Arms proficiency, or a hired marshal.
**Begin** charges the employer the table's gold; a player's count is held to the
qualifying number and the trainer's room. **Finish** waits for the batch's time and
**Stop** refunds nothing. The Judge may go past a problem with a warning.

**Inspect**, in the Unit section of the company's group sheet, asks which trainer you
own inspects the unit; the stacks of types that trainer can train take the Manual of
Arms morale bonus on their rows until it lapses.

![](../releases/v2026.11.30.1/henchmen-inspect.png)

The officer chosen in the window, or dropped on a card's officer line under
**Organisation chart**, sets the card's **Officer's morale** and **Officer's level**
from what they command (RR 171). A mercenary officer with no level starts at the rank's
level; a title the page does not print leaves the morale blank. Clearing the line
resets the level to whoever then leads.

A company's bodies bill monthly on the company's own wage clock, which starts when it
is made. Pay wages pays it with the rest of the payday, into its purse.

Candidates are plain records until this moment — a Class I market can roll
hundreds of them, and creating hundreds of actors would be unusable.

## Keep a retinue

**Roster** shows every hireling with its loyalty, morale and wage standing,
filtered by kind, under the henchman limit and the month's wage bill. Drop a
character on it to take them into service. Open it from an employer's sheet: on
the module's sheet, the **Roster** chip on the **Followers** tab; on the
system's sheet, the people icon in the window header.

![](../releases/v11.9.0/henchmen-roster.png)

*An employer's roster: who is hired, on what terms. Press a hireling's name
for its wage clock, record and history. The loyalty and obedience throws stay
the Judge's; a calamity or a penalty on the record, a transfer and a dismissal
sit on the row for the hireling's owner, and a transfer offers only your own
characters.*

A transfer moves the hireling's ownership with it. The new employer's owners can
work the hireling's row from then on, and the players who owned it through the old
employer no longer can.

**The Followers tab has three views.** Once the character has a henchman, a hired
unit or a monster follower, a **Cards / Org chart / Locations** switch sits under
the tab's heading. Org chart draws the henchmen and hired units as a tree by who
serves whom; Locations lists them by the place each stands on. On either view the
owner can send a follower out to a place and recall it, and a player never sees a
place whose roster marks the group hidden.

**A hireling's own sheet carries a Service tab**: the same record from the
hireling's side — loyalty and its parts, morale, the terms, the wage clock,
the employer, the ledger and the events — with the Judge's throws beside it.
Any ledger entry can be marked compensated there, or in the roster, by the
hireling's owner, and restored the same way; a tampering entry is lifted or
restored by a Judge alone.
A signing bonus the employer could not pay stays owed on the Signing bonus row,
where the hireling's owner can **Pay** it or **Forgive** it.
A calamity still owing its loyalty throw marks the tab and the sheet's
in-service chip until the Judge rolls it.

![](../releases/v11.9.0/henchmen-service.png)

*A henchman's Service tab: standing, terms and employer, then the ledger and
events, with the employer's chip in the window header.*

Hover any figure on the Service tab to see where it came from: a score's
parts, the wage's terms or the wage table it was read from, with the page.

![](../releases/v11.10.0/henchmen-service-provenance.png)

*The morale figure hovered: its parts, the employer's morale power among them.
Obedience reads the same morale score.*

**A hireling opens on the same sheet as any character.** The compact Follower
Card is there if you want it: right-click the hireling in the Actors
directory and choose **Use Follower Card sheet** (**Use full sheet** turns it
back), or press **Cards for all** on the roster to give the whole retinue the
card at once (**Full sheets for all** undoes it). With the module's sheets, a
monster opens on the card whether hired or not, with the full stat block
behind its **Full sheet** link.

**The card is the sheet's shape, smaller.** Its band sits in the window
header with the portrait, class and level (or Hit Dice), the name, and the
tools: **Attack** and **Skill** add a line for the table only, **Commit**
and **Reset** keep or drop the card's own figures, **Full sheet** opens the
rest. Below, three columns: hit points, the card-only armour class, speed
and load, morale, loyalty and the six scores; the powers and proficiencies,
each on one line with its roll, the adventuring throws and the attacks (press
the row to throw, the pencil to edit it); notes, what is carried with the
worn toggle and the coin, and a caster's slots. **Star a power** and the
employer's Followers tab shows it on the follower's compact card beside the
attacks; unstarred, that card shows the six readings, the attacks, the saves
and what is worn, and a red dot after the name while a calamity throw is
owed.

![](../releases/v11.9.0/lib-follower-card.png)

*A follower's own card: the band and its tools in the header, then vitals and
scores, powers, throws and attacks, notes and what is carried.*

![](../releases/v11.9.0/lib-followers-tab.png)

*An employer's Followers tab: a compact card for a henchman and for a hired
monster, with its saves-as line, and the month's wages above.*

**A power is worth what your book says.** The henchman limit, a hire's base
loyalty, the hirelings' morale bonus and the hiring-offer bonuses read the
value the importer located on each power's page, or an Active Effect the Judge
gives the power; the module supplies no figure for a power it knows only by
name. A power held with no value is named where it would apply: on the roster,
in the henchman-limit refusal, and on the hiring and obedience pages.
The Judge's **Update Abilities** button, at the top of the Items sidebar,
refreshes every ability in the world, the copies on characters included,
against the current import.

![](../releases/v11.9.0/henchmen-powers-values.png)

**The limit starts from your book's figure and the employer's Charisma, or
not at all.** The base arrives with the Rules tables, imported in Getting
Started or by **Rules tables** in the **Reimport One Shelf (GM)** macro (*ACKS
Extras Macros* compendium). Until they are imported no limit is counted. An employer with no Charisma score, such as a monster leading henchmen,
shows no limit on its roster, and none is enforced on its hires.

![](../releases/v11.9.0/henchmen-limit-none.png)

**A wage is coin that changes hands.** On payday the employer's coin leaves
their stores in the order their sheet states
([where coin is paid from](character-sheet.md#where-coin-is-paid-from-and-where-it-lands))
and lands where each hireling receives coin, so the two have to be where coin
can pass between them: together, or the hireling on the employer's roster.
What the employer cannot pay exactly is kept as arrears, and the hireling's
history records that payday as a part-payment with what is still owed. A
payment that is refused says why and records no payday.

**Pay wages is one payday wherever you press it** — on the character sheet's
Followers tab, on the system sheet's Hirelings tab, in the roster, or on the
Judge's wage card. It pays what the wage clock says is due — a month's wage
(RR 168) for each whole month gone by since that hireling was last paid — and
when nothing is due it says so, with the days until something will be. The
Followers tab states what is due beside the button, and offers the button
only while something is; until then it states what the payroll costs a month
and how many days remain before the next wage falls due. Those days pass as
the world's clock does. A player who presses it for hirelings the
Judge runs has the payday carried out by the Judge's seat; with no Judge
connected it is refused and says so, and no coin moves.

![](../releases/v10.1.0/henchmen-wages.png)

*The Followers tab with a wage due: what is owed stated beside Pay wages, and
the hireling's card listing the coin they hold.*

![](../releases/v11.12.0/henchmen-wages-due.png)

*The card the Judge is whispered once for each month an employer owes, with
**Monthly wage reminders** on (Settings tab → Game Settings → ACKS II — Extras):
who is owed and the total, and the buttons that pay
the wages or mark the month missed.*

![](../releases/v10.2.0/henchmen-next-due.png)

*The same tab with nothing due: what the payroll costs a month and the days
before the next wage, and no Pay wages button until then.*

**A hireling's coin is theirs to arrange.** On a full sheet it is arranged as
any character's is. On the Follower Card, each coin row is listed; a row
holding more than one carries the scissors, which divide a pile off to hand
over, and **Gather coin** folds matching rows back into one. Once they have
more than one place to keep coin, the card offers the same **Pay from** and
**Receive into** choices a character has.

![](../releases/v10.1.0/lib-follower-card.png)

*A hireling's card from their player's seat: coin carried loose and coin in a
satchel, each row with its divide control, wages set to land in the satchel.*

**A hired unit keeps its own purse.** A unit's sheet lists its coin under
**Purse**, which is where its wage lands. Coin can be dropped onto the sheet
and dragged off it again like any other purse. A unit carries nothing else, so
any other item dropped there is refused and stays with whoever held it.

**A beastman band can be a hired unit.** Pick the employer in the group sheet's
**Unit** section (Actors sidebar tab → the group → **Employer**; see
[Groups of monsters](monsters.md#groups-of-monsters)). Each body of a generated
stack is billed the monthly wage of its troop type in the Beastman Troops table
(RR p. 441), and a stack generated with a special troop costs that wage plus
the elite addition (MM p. 55). The Followers tab, the Roster chip and a payday
count them. Re-import the Revised Rulebook to read the wage column, and the
Monstrous Manual if it was imported before the elite figures were read; a stack
whose wage is not read bills nothing. A unit's bill also counts the groups
inside it that have no employer of their own. A market hire joins the
employer's mercenary group only, never a beastman band the employer pays.

![](../releases/v10.1.0/lib-group-purse.png)

*A hired unit's sheet: its purse totalled above the coin it holds, with Gather
coin offered because two rows hold the same coin.*

The Judge adds permanents (a rescue, a betrayal), and can mark an entry
**Compensated** — it stays on record but stops scoring.

## Macros

The **ACKS Extras Macros** compendium (Compendium Packs sidebar tab) carries
five henchmen macros. The first four act on the selected token's actor, or on
your own character when nothing is selected.

- **Loyalty Check (Selected)** rolls a loyalty check for the selected hireling,
  with its employer's modifiers, the way the retinue's own button does.
- **Obedience Check (Selected)** rolls an obedience check for the selected
  hireling.
- **Generate Followers (Selected)** opens the followers dialog for the selected
  character. Its classes, grants and troop tables are read from your Revised
  Rulebook with the rules tables, and until they are imported the dialog does
  not open. Pick the class and, below it, a **Troop table** (a player can pick only
  another of the class's own tables); a class that gains no troops stands on "No type rolled". The
  card names the die each troop type was rolled on, and hovering a figure gives
  its formula and page.
- **Recruit Monster (Targeted)** recruits the targeted monster for the selected
  character, as a captive or by an offer; it asks which first.
- **Process Recruitment Time Now** advances every place's postings by the time
  that has passed (GM only). The same happens on its own as the calendar moves.

## Common problems

**"No market at this place."** Press **Add a market** in the location sheet's
header, or on its Settings tab.

**Nobody arrived.** Time has not passed, or the month's pool was rolled and came
up empty. Check the posting's roll detail.

**A candidate says "reserved".** They accepted with no GM online and nobody
present could create the actor. It materializes at the next GM connect.

**The level cap refused the posting.** The cap reads the employer's level, or
the level you *presented* if you set one (RR 168).

**Two actors appeared for one hire.** This should not happen; hiring is
exactly-once even across duplicate GM sockets. If you see it, it is a bug worth
reporting.
