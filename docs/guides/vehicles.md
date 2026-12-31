# Vehicles

Carts, wagons, chariots, palanquins, galleys and ships are actors, with their
seats, crew, team and hold, and a speed that follows the load.

## The sheet

Pressing the picture changes it. A triangle on a tab says that page has a warning:
**sinking** on Travel, **over capacity** on Hold, **short-handed** on Aboard.

## Setting one up

A vehicle holds what its book prints and derives the rest. The **Kind** decides
what the other tabs offer: a wagon is pulled and driven, a ship is crewed.

1. Open the **Actors** sidebar tab. Press **Create Actor**.
2. Type `The Heron` under **Name**. Pick **Vehicle** under **Type**.
3. Press **Create Actor**. Open the **Details** tab. Pick **Vessel** under **Kind**.
4. Type `60` under **Structural hit points when whole**. Type `60` under **Structural hit points left**.
5. Type `5` under **Armour class**. Open the **Figures** tab. Type `90` under **Sail**.

   ![](../releases/v9.6.0/vehicles-details.png)

   *A vessel's Details: her kind, her hull and her armour.*

6. Open the **Hold** tab. Type `500` under **Cargo capacity (stone)**.

On **Figures**, a cart or wagon has **Load and speed** rows in place of the printed speeds, each
naming a team, a load and a pace. Who is aboard comes from what you put there.

## Stations, and loading it

**Aboard** shows one group per seat she has. Named people are chips, typed counts
are the **unnamed** complement, the two add up, and an empty officer's chair says
what it is costing her.

On the vessel's sheet, with Marcus and Elena actors of your own:

1. Open the **Aboard** tab. Open the **Actors** sidebar tab.
2. Drag **Marcus** from the sidebar onto **Stations**. Tick **Passengers**. Press **Assign**. You see **Stations**. You see **Marcus**.
3. Drag **Elena** from the sidebar onto **Captain**. You see **Elena**.
4. Type `2` under **Passengers — unnamed**.
5. Open the **Crew** tab. Press **Add a role**. Type `Rower` under **Role**. Type `4` under **Full complement**. You see **Rower**.

   ![](../releases/v2026.11.14/vehicles.png)

   *A vessel short of hands, with a captain and passengers aboard.*

An actor dropped off a seat asks what they are (passenger, a crew station, the
team, or cargo), with the cost of each stated before anything is written; a drop
on a seat takes it without asking. Another vehicle can only ride as cargo. An
item dragged from a character's sheet is moved into the hold, and one from the
sidebar or a compendium is copied in. A crew member without the proficiency
their seat asks for wears an **unqualified** badge. Once your voyage tables are
imported, a group shows what its hands are worth beside their head count (RR
ch. 7); until then it counts them in full.

On **Crew**, a row under **In harness** counts animals with no actor of their own, and real
and counted pull add up. The sheet has no control that adds such a row.

What each role costs:

- a **named passenger** weighs body plus carried gear; an **unnamed** head costs
  the per-head rate, the book's generic traveller, belongings included;
- **crew** and **draft animals** cost no cargo, except a non-motive crew's **gear**;
- an actor carried **as cargo** costs its full mass, and a **stack** counts every
  body it stands for, its chip marked with the count;
- passengers and cargo share **one pool** (RR ch. 4, ch. 7), and a ship short of
  hands frees their berths for cargo.

On a cart or wagon, **Aboard** also has **Board for best pace**, which loads
everyone the vehicle would carry faster than their own legs, slowest first, until
the hold is full, and **Re-board as before**, which puts everyone back where the
last change found them.

## The hold

**Hold** shows what she carries against what she can, and the same figure decides
a wagon's speed row, **Board for best pace** and a market purchase. A blank **Stone per unnamed
passenger** uses the rate imported with the voyage tables.

On the same sheet, with a Coil of rope item of your own:

1. Open the **Hold** tab. Type `3` under **Stone per unnamed passenger**.
2. Open the **Items** sidebar tab. Drag **Coil of rope** from the sidebar onto the window. You see **Coil of rope**.
3. Type `4` under **How many**.

   ![](../releases/v9.6.0/vehicles-hold.png)

   *A vessel's hold, with gear aboard.*

4. Press **Unload** on **Coil of rope**. Press **Yes**. You see **Nothing aboard**.

The freight list tags **trade goods** bought at a market, and goods kept aboard
**for someone** (see below). A row dragged onto a character's sheet leaves the
hold rather than being copied.

## Deploying it as a place

Circle the wagons, or tie the ship up at the quay:

1. Open the **Place** tab. Press **Deploy**. You see **Deployed as a place**.
2. Press **Strike**. You see **On the move**.

### File her under a place

A deployed vehicle is filed under the place where the party stands (the town it
is in, or the place the map belongs to) unless another is chosen, or none.

On the vessel's sheet, with Old quay a location of your own:

1. Open the **Place** tab. Pick **Old quay** under **Deploy under**. Press **Deploy**. You see **Deployed at Old quay**.

   ![](../releases/v9.6.0/vehicles-deploy.png)

   *A vessel deployed under a place.*

2. Press **Strike**. You see **On the move**.

While she is deployed her token stands beside the party as a point of interest,
walked to like any place's, and anyone aboard is at her, on a map or not.
Characters can keep goods aboard from their own Storage tabs, and the Place tab
lists them by owner. Striking leaves everything aboard, and a token you placed
yourself, or a place she was already filed under, stays. The party's **Train**,
on the party sheet, has the same toggle beside each vehicle it brings. A player
can deploy and strike a vehicle they own; the Judge's client places the token.

## Taking it to market

A mercantile venture's toll and market impact are figured on the transport a
party brings (RR §VIII.6). **Enter the market**, on a market's **Ventures** tab
([Mercantile ventures](markets.md#mercantile-ventures)), lists your vehicles at
their hold's capacity, with a number for porters and pack animals.

Buying or selling a load offers a **hold**, your packs or one of those vehicles:
a purchase over its free room is refused before any haggling, and a sale takes its loads
across as many sacks as it needs, and goods someone else keeps are never sold.

### Bring a cart to the gate

On the sheet of a place with a market, with Marcus and Old cart your own and
Marcus's token at that place on a map:

1. Open the **Trade → Ventures** tab. Pick **Marcus** under **Acting as**. Tick **Old cart**.

   ![](../releases/v9.6.0/markets-venture-vehicles.png)

   *Entering with a cart ticked.*

### Load the cart

On the same tab, once the party has entered and a good it solicited is open to
trade, each a day's work:

1. Pick **Old cart: 100 st free** under **Into**. Type `2` under **Stones**.

   ![](../releases/v9.6.0/markets-venture-hold.png)

2. Press **Buy 2 st for …**. You see **2 st carried**.

## Mounts, and animals in harness

A mount is an actor, not a piece of gear. Binding one says so in a notice, the
rider moves at its pace, the party sheet shows a mount chip beside the rider,
and the mounted-combat rules have something to read.

### Say an animal can be ridden

Whether its kind can carry a rider and what it was schooled for are separate.
Neither is read from an animal's name when you import it.

On the sheet of Bess, an animal of your own:

1. Open the **Service → Animal** tab. Tick **Can be ridden**.

**Trained for**, on the same tab, is the role the mounted-combat overlay reads
(RR ch. 6). It is blank and unavailable until the rules tables are imported with
the Monstrous Manual connected, or the roles are entered by hand under
**Compendium Packs tab → ACKS Extras — Rules Tables**. An
animal with no role is not war-trained on the mounted-combat card, and a Follower
Card shows the role picked.

### Mount a rider

On the sheet of Marcus, a character of your own:

1. Open the **Actors** sidebar tab. Drag **Bess** from the sidebar onto the window.
2. Open the **Gear → Equipment** tab. You see **Bess**.

   ![](../releases/v11.1.0/vehicles-mount-kit.png)

   *A rider's Equipment tab, with the mount named on it.*

Binding takes ownership of both actors. A creature that is a monster rather than an
animal is ridden when dropped on the **Mount** line of the Equipment tab;
dropped anywhere else on a character it is hired. That line also says what the
mount is bearing ([the character sheet](character-sheet.md#equipment)).

Mounting moves none of your kit, and the mount bears you and all you carry.
Gear dragged between your sheet and your mount's is moved, not copied. An animal dropped on an unlinked token's sheet takes that token as rider.

With the **Overlay: mounted saves** setting on (Settings tab → Game Settings →
ACKS II — Extras → Automations), damage to a rider or its mount brings a card asking for the
save the overlay reads (RR ch. 6). It comes once, whichever seat dealt the
damage, and needs a Gamemaster connected.

### See the save a hurt rider owes

With the setting on, and Marcus mounted, on the map and hurt, but not to nothing:

1. The chat shows **Stay mounted: Bess**.

   ![](../releases/v11.2.0/equipment-mounted-prompt.png)

   *The card after a rider's hit points are lowered on the sheet.*

### Get off the mount

On the rider's sheet:

1. Open the **Gear → Equipment** tab. Press **Dismount**.

### Harness an animal to a wagon

A rider on a horse that is in a wagon's team travels at the wagon's pace.

On the sheet of Old cart, a cart of your own:

1. Open the **Aboard** tab. Open the **Actors** sidebar tab.
2. Drag **Bess** from the sidebar onto **In harness**. You see **Bess**.

   ![](../releases/v4.2.0/vehicles-team.png)

   *An animal in harness.*

A team is counted in heavy horses. What an ox or a mule is worth arrives with the
travel tables; until then heavy horses still add up and others show a dash.

## Making it move

**Travel** shows the speed the vehicle actually makes, with a list of what
reduced it: a vessel's short or hungry crew, stowed mast and wind; a land
vehicle's heavy load and ground. Wind and ground are your view of the moment,
not properties of the vehicle. A ship's day is not a party's day: with your
voyage tables imported, **Travel** also prints the hours in a voyage day and her
**miles per hour** (RR ch. 7).

### Change the ground

On the sheet of Old cart, with a horse in its team and a speed row of its own:

1. Open the **Travel** tab. Pick **Forest** under **Ground today**.
2. Tick **On a road**. Tick **Heavy rain**.

   ![](../releases/v4.3.0/vehicles-terrain.png)

   *A wagon on a forest road in the rain, and what each did to its pace.*

A wagon on ground that wheels cannot enter without a road is **stopped**, not
slow, and says so.

### Change the wind

On the vessel's sheet:

1. Open the **Travel** tab. Pick **Strong** under **Wind**.

## Damage, and what it costs

Her hull is her structural hit points: what she has left beside what she has
when whole.

On the vessel's sheet:

1. Open the **Details** tab. Type `30` under **Structural hit points left**.
2. Open the **Travel** tab. You see **Hull**.

   ![](../releases/v4.6.0/vehicles.png)

   *A holed vessel, her speed and her repair.*

**Travel** draws the hull as a bar. Once she has taken damage it says whether her
**damage** or her **missing hands** governs her speed, and what a **repair** takes
with the hands aboard, at sea and at a dock, and in how many turns (RR ch. 7).

At nothing left she is **holed through**. Where the imported tables give the
figure, **Start the clock** rolls how long she stays up and **Round passes**
counts it down.

Which attacks can harm a hull, and how much of a hit lands, is your book's to
say (RR ch. 7). The `acksExtras.vehicles.damageToVessel(amount, source)` call, for
a macro, answers what a hit does at your imported shares and leaves her hull as
it was.

## Getting lost, and getting holed

At sea, **Travel** carries two throws (RR ch. 7): navigation keeps her on course,
and the hazard throw is the captain's on entering water that holds a hazard.
**Waters** and **Hazard**, beside them, say what each is made in. A click rolls
with those and with what can be read from who is aboard. A right click opens the
override board, where the circumstances, the modifier and the target can all be
changed: **Roll once** stores nothing, and **Save changes** keeps them on the
vessel for later throws without rolling. A failed hazard throw states what the
hazard does to her, from your imported tables.

On the vessel's sheet:

1. Open the **Travel** tab. Press **Navigation throw**. The chat shows **Navigation throw**.
2. Right-click **Navigation throw**. Tick **Pathfinding aboard**. Press **Roll once**. The chat shows **Pathfinding aboard**.
3. Press **Hazard throw**. The chat shows **Hazard throw**.

Both cards are whispered to the Judges; a Player's navigation throw shows `???`.
