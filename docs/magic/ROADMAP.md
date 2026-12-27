# Magic — Roadmap

Re-issued 2026-11-14.

What is designed and not built. Each part below carries the design of what remains.

Each part below ships the Judge tools for what it adds. The order is the
owner's ruling of 2026-09-25 (DECISIONS, "The order, and the scoping's eleven
questions, ruled"): 2 and 4a before 1b.

- **2 — Casting and tracking.** Not built: area templates, line of sight, and what a creature that enters
  an area later gains (nothing today); an expiry card for a non-summoning
  spell's record; combat rounds that age a cast record by the clock (combat does
  not move it); the spellbook migration to
  references ([equipment ROADMAP](../equipment/ROADMAP.md), "Spell book
  contents as documents"); the Magic tab's corruption and stigma meters,
  concentration indicator and effects grouped by cast; a
  spell-effect section on the Active Effect sheet; Judge macros (drawing an NPC's
  repertoire, sweeping expired records, dismissing summons) and settings; and the
  formation's own spell countdown as a view of the cast records where world time
  advances, since two clocks would then age one spell. A points or gnosis caster
  keeps the pool strip until its engine lands.
- **From level 6.** Not built: beholding and earshot warnings, the
  perpetual cap, triggered starts, and where a teleport lands. Rituals come with research
  (part 5).
- **4a — Magic items.** An item's powers cast spells (`magic/item-power.mjs`).
  Not built: plain bonuses while worn from a Journal or Tome row (the register's
  `effects` through `equipment/grant-changes.mjs`), auras through the item run,
  charges filled when an item is found, a power brought about by a hit or a
  cleave from the attack itself, the Journal's items that cast no spell row of
  the library, a potion drunk on top of another, drawbacks and the restriction
  of an item to a class; the cursed reveal put to the Judge; JJ traits; the
  markets bridge (commissioning); and definition nodes for the `magicProperty`
  tokens, which closes a spoil's `researchEffects`. The magic-items feature's own
  gaps are in [its ROADMAP](../magic-items/ROADMAP.md).
- **1b — Foundation: the math.** The Build tab prices a custom spell from the
  Judges Journal's charts (`magic/spell-cost.mjs`). A row's piece
  (`magic/spell-pieces.mjs`) writes its effect rows, for every type. Not built, in the cast itself: slowed movement, a speed doubled, one more attack, a token moved or teleported, the weight
  a spell may move, a throw against the unwilling alone, a target changed while it lasts, gusts, damage to
  structures, a delayed trigger, an area that scatters or stands round a creature hit,
  a throw as a fighter, in pairs or on a natural 20, earshot, an area that spares some,
  a creature raised only where a save fails, what a corpse to be raised must have been,
  a maximum of hit points lost, a Hit Dice pool or a count of creatures thrown for, the fewest Hit Dice first,
  a later save by the creature's Intellect or Hit Dice, a slumber no blow ends,
  a wound to the body made or mended, a cure each round that ends paralysis instead, a cure's reverse beside it, an undead harmed by a cure,
  an illusion that attacks, how many duplicates stand, a spell ended when its bearer speaks or moves or when an illusion is struck or touched, two ranges in one spell,
  two effects held to different kinds of creature, a save against being detected, a limit of casts
  a day or week, a cap on special abilities, a summoned creature's own save, an invisible creature shown to the caster alone, blows and missiles turned aside, a spell held off or ended
  as it reaches a warded place, a caster who must stand still, a guard spent by its first use, an immunity against evil alone, a new form read from its creature, dice added to a blow, a bonus held to each of several weapons, and a wall that harms who passes it later; AXIOMS 18 as a second producer of the
  charts; HFH ch. 8's eldritch source column; a magic type's source factors
  offered beside the printed sources.
- **3a — Magic types.** What the Judge's own magic type does not hold yet: the
  knobs the ACKS I systems need (shade, resources, ceremony), JJ ch. 15's
  shaded magic (JJ 381-383) and the earlier scroll or potion trade. `kind.magicType`
  makes the printed types: JJ ch. 15 with the ch. 12 grids, and BTA, HFH and
  Annals of the North for the others. Also the `VALUE_SCALES` `arcaneValue`
  and `divineValue` wiring (`powerValue` moved onto `levelValueField()`).
- **3b — Eldritch.** Shades move from the open family to code when the
  corruption engine branches on them; a corruption ledger on the caster
  (points and weaknesses); the Annals of the North ceremonies; the HFH shaded
  eldritch list, its ACKS I names converting through
  `register/_refs/conversion.json` (an unknown name stays plain text). The
  casting engines for slots, points, stigma and corruption are pure modules
  (`magic/engines/`) with a thin document layer, beside one shared ceremony
  procedure.
- **3c — Gnosis and ceremonial.** The shared ceremony procedure (performance
  ladder, mishap tiers, stigma, purification); BTA invocations and
  implements; HFH codices, trinkets and talismans — items on the flag 4a
  ships. Deferred (owner, 2026-11-19), reopened for the By This Axe batch (owner,
  2026-11-27); the rulings these build to are [DECISIONS.md](DECISIONS.md),
  "Gnosis and ceremony", "An invocation casts through the gnosis procedure"
  and "Stigma, corruption, Purify and the implement set follow the owner of
  what they write". What remains:
  - the By This Axe creatures an invocation summons, which the library does
    not hold (the Summon band takes a dropped one), and hits that drain Hit
    Dice: these are lines on the card;
  - three parts of the approved D-series canvas: the stigma badge and the
    portrait's step in the cast dialog's head (D1); the Magic tab list's "Last
    used" tag, which needs a cast to record the set it used (only a botch's
    damage names one today); and the list's drop target (D6b);
  - an HFH ceremony table set, once a reader exists; a record held for a
    regular or methodical invocation's performing time; purification as a turn
    activity; the throw that identifies a trinket, and making a talisman as a
    research project (its costs are imported).
- **3d — Spellsinging.** The points engine (a cost by spell level from the
  type's ladder, and recovery), tapping, and extemporaneous builds through the
  cost engine (needs 1b).
- **4b — Magic items: Treasure Tome.** The Tome's tables and entries import
  (importer DECISIONS 2026-11-17, "The Treasure Tome wins whole: …"). Not
  built: its Mechanics block (activation time, frequency, cancellation) read
  onto the item flag's activation; what a perpetual, triggered or
  proficiency-granting effect does in use; and the appendices (item generation,
  traits, corruption, weapon development, potion miscibility, monsters).
- **5 — Research.** What remains: a visible link on the researcher's sheet;
  components and compounds; XP, a
  breakthrough's included; the
  spellcasting-services bridge; a sanctum's apprentices (RR p. 386); an
  assistant's own project under a researcher's supervision, with the levels it
  asks for (RR p. 390); and what a treatise adds to a library's value (RR p. 146). The lore advantage of an experiment is recorded and changes
  nothing. A sacrificed character's value reads the XP
  award for its level from a table that is not imported, so the Judge's value
  box is the only way such a victim yields (DECISIONS, ruling 226).
  The RR ch. 8 design also holds arcanogenesis (AX1's design and genesis
  vat) and AX7's compounds, a substitution layer over components; a Judge's
  ledger over every project in the world; an NPC repertoire helper (a random
  draw by level, no figures); and a project's facilities, which are its
  location's (DECISIONS 2026-09-25, answer 4).
- **6 — Optional rules.** Overcasting (JJ ch. 16, a setting off by default),
  spell damage against structures (RR ch. 12, through the vehicles feature's
  `spellAreaFactor`), magic in construction, and mortal-wounds inputs from
  tracked effects.
- **Extractions, books and walks the parts above need.** Table documents
  `acks.magicTypeBuilder`, `acks.eldritch`, `acks.spellsinging`
  and `acks.overcasting` (the magic-item tables are
  `magicItemTables`; `magicItems` stays markets'). Books: HFH, the Almanac of
  Unusual Magic, the two Annals of the North posts and AXIOMS, under ids that
  cannot collide with the adventure ids (such as `axc1`, `axi17`,
  `axse2020`), each added only once an extraction reads it. A repair keep-policy
  for magic types. Each part is walked on content imported from the seat's own
  PDF (a caster for each engine, an item for each activation kind, a project
  for each research kind), never on a fixture built by the API.
- **A held cast whose caster's whole actor is deleted.** Foundry fires no
  `deleteActiveEffect` for the embedded records of a deleted actor (confirmed
  live), so concentration's end never runs and
  that cast's recipient records stay standing untimed. A Judge ends them by
  hand, from each recipient's effects. A sweep that finds recipient records
  whose caster no longer exists would close it.
- **One card per cast.** A cast posts two cards: the system's spell card, from
  the `spend()` that runs core's `_useSpell` (docs/lib/API.md, the cast seam), and
  the cast card. Both show on every cast, so a Judge sees the spell twice;
  folding the module's card into the system's, or suppressing one, is not built.
- **A range ring while summons are placed.** Board 21 of the cast canvas (approved by the owner, "Build it now", then moved out of the 2026-11-19 minor: "no new surfaces") draws a dashed ring of the spell's range around the caster's token while the seat clicks the summons' points, with a counting banner. The range check itself is built (lib `pickPlacement`); the ring is not. The rulings are [DECISIONS.md](DECISIONS.md), "Summons join the spell cast".
- **A caster stashed in a party that is in a fight summons by click.** A summoning joins its caster's party only while the party is in no fight. A caster still stashed in a party that is in a fight has its cast placed by click, and a spell that states a range is refused to a Player for want of a caster token to measure from.
- **The Magic tab's summon row counts the scene in view.** Creatures held in a party read 0 from a scene the party's token does not stand on, on the standing figure and on the joined one.
- **Creatures of one cast made into a party share one appended number**, where the creature's prototype token appends one to its name.
- **What changes the end of a conjuration's control.** Three printed abilities change it (RR ch. 3, p. 115; JJ ch. 12, pp. 312 and 328). Two give a save that keeps the concentration against damage while a conjured creature is controlled, with a printed bonus when both are held; the third makes a conjured creature leave instead of turning hostile when concentration breaks. Building them takes an ability-domain `summonControl` effect kind with importer rows on the three entries, a keeper lib's `loseStates` consults before it lifts, the cause carried to `castControlOutcome`, and a tooltip naming the ability and its page. Until then a Judge who applies one changes the spell row's "When control ends" before the end, or the creature's token after it. Conjuring magic items that change it (JJ ch. 4) are not covered, and whether the JJ p. 328 ability answers a cap reached undismissed is the owner's to say; the design is on the rules shelf (`salvage-20261201`).
- **A warlock's dark-path rewards are granted at their levels.** The dark-path choice grants one description-only power and each later rung the generic one; the rewards the path names are never granted, so a character holds them only by a Judge's drop from the library.
- **A conjured creature out of range loses its control.** The page ends control when a conjured creature is out of range, and nothing measures that while the cast is held; a Judge ends the concentration by hand.
- **A light cast onto an item.** A cast light sits on a creature: the caster, or the target a recipient row names. The cast window has no item pick, so a light spell cast on a weapon, a shield or a stone becomes a light on whoever the row names, never on the thing. An item pick in the cast window is a board of its own (the 2026-11-25 bug-batch board 2, decision 2).
- **A light ended by dispel.** A dispel row only records today, so a dispelled light keeps shining until its owner deletes the record or its duration runs out.
- **A light spell held by concentration.** A cast held by concentration writes the held record (`heldRecordData`) and no light: its light rows change nothing until the held record carries them.
- **A dice formula the cast rolls for a summon's number.** A summon row's number is a whole figure (`amount`), and the cast window's count is one too. Two of the calling spells print their number as dice (RR ch. 5, the spell descriptions); neither carries a summon row today. Rolling it needs a formula on the row, a reader in the importer and a roll at the cast, with the figure's tooltip naming the dice and the page.
- **A reversed purify spell.** The purify entry's reverse, which spoils what its forward form cleans, has no rows: no apply kind models it.
- **What the level 1 spells leave to the Judge or to another feature.** Each is a card line, a default or a blank today:
  a points tradition's cost is shown and never spent (DECISIONS, ruling 98); the heal at each rest of the Death-save spell, and
  its save part, which needs a status gate kind in the register lint; the casting time one invocation level prints (ruling 207);
  a magic weapon's bonus on the save a weapon-destroying spell asks (ruling 124); an XP-valued character victim (above, part 5);
  the leaping spell's distances (formation's); tracking and evasion for the spell that hides trails (ruling 137); an automatic
  climb or trap disarm in the crossing and trap paths, which ignore records; a spell-granted Climbing as a candidate for a
  party's best skill; a reaction bonus for a proficiency a record grants (`ifHas` reads ability items only, and the
  bonus of the spell that grants Mystic Aura reaches only a bearer who holds the item); the target's side of an opposed
  reaction roll, which reads no records; a per-row target filter, since the spell's filters cover both forms and so one
  reversed form's living-only gate is not applied.
- **What the level 2 to 9 spells leave to the Judge.** Each is a card line or a record today: an extra
  attack, a doubled speed and an extra weapon die; a rolled number of targets or of creatures called; healing by what another creature lost; a save or an effect that
  varies with the target's size or Hit Dice; damage to structures, by a wall, or on a later round; immunity to mundane damage; the
  layers of the wards against spells and the sphere that stops them; the mortal wounds roll of the maiming spell; a rune's trigger; a curse's own effects beyond
  its record; the attack throw of a conjured weapon after its first round; speech ending the silence spell; and what a ritual does to a domain; and of AX2's five own spells,
  Remove Curse's and a higher caster's hold on the sleep, the change that follows the sickness by some days, the new body's three scores and what the shaped stone saves a project. A record's armour
  class is read at the attack and is not in the figure the sheet prints. A dispelling meets only spells cast with this module.
- **A scroll, or a monster's spell-like ability, is not a source of castable spells.** Only magic's repertoire registers one
  (`registerSpellSource`), so a carried scroll shows no pale throw. The scroll waits for the spell pointer of the magic items
  (part 4a).
- **A grant with no level pair of its own is read at the bearer's level.** The spell that hides trails therefore reads its
  throw at the bearer's level, against ruling 137, which reads it at a level the cast supplies (`cast-mods.mjs` `partOf` sets
  a part's `atLevel` only where the row carries the pair). Giving such a grant the caster's level is not built.
- **The pale caster level leaves out the caster's ability deltas.** `repertoire.mjs` takes `casterLevel` alone, while a cast
  adds the deltas (`castAbilityLevel`), so a pale throw can read at a lower level than the cast would use.
- **The creature-kind pick offers no dragon kind,** since no module kind key exists.
- **Caster abilities the cast does not read** (ruling 111): a caster level that counts only for dispelling or against magic
  resistance; a summoned creature's hit points; a damage type tied to a selection; a swap of
  attack progression; a concentration save; and buffs from places and items.
- **A card that stores an inventory answer.** A declared cast drops an item that leaves its holder; no chat card stores a bucket
  answer yet, so nothing drops one from a card. A value set by hand in a bucket is not in the stored answer, so re-reading a
  stored answer loses it.
- **Tooltips that stop short of their source.** An unaffected target row's reason is in its tooltip only; the invocation cap's
  tooltip names the ladder and the class level, and the ladder carries no page reference; the workshop research project's level
  tooltip cites the library's page for every kind; a chip under a table set by hand shows an empty citation; the save and damage
  parts of caster abilities sit in the cast card's level note tooltip, which a cast with no level drops (needs `/design`).
- **Open for the owner on the level 1 spells.** Whether lawful undead count with the lawful incarnations that holy circle's
  reverse names (as shipped, they do not); and three questions proceeded on at their defaults (DECISIONS, "Owner questions at
  their defaults, on abilities, saves and the sheet"): whether Humanoid should count giants, whether Living should leave out
  constructs, incarnations and enchanted creatures, and whether a Judge's line keeps the page's clause or becomes a
  structural line.
- **Unchecked against the books:**
  whether the monster book's overview prints a general susceptibility multiple that ruling 67 does not read, and whether the
  Eldritch Magic supplements or AXIOMS add component rules that rulings 209 onward leave out.
- **The system's own sheet has no row gate.** The Magic tab's rows show the cast's verdict before the press; on the system's sheet a Player learns of a refused cast from the notification (`cast-gate.mjs`) or the cast window's foot.
- **The cast window reads the system's one slot grid where no list's slot row answers.** A spell with effect rows that names no list, or whose list has no slot row at the character's level, is judged in the cast window by the system's count at its level (`castCapacity`'s `core` source), which on a class with two lists is the first list's maxima against every list's casts. The Magic tab's row and the gate claimant no longer read it (`listGate`).
- **Forgetful for one spell.** A studious caster whose formula for a spell is lost is forgetful of that spell alone until it is back (RR p. 181); the condition reaches every spell of a list.
- **Casting in armor.** No cast asks whether the caster may cast in the armor worn (RR pp. 90, 107), so neither a warning nor a block is given.
