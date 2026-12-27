/* global foundry */
/**
 * `acks-extras.group` — a STACK of near-identical creatures held as one actor:
 * a mercenary platoon, a pack of kobolds, a flight of manes. See
 * docs/lib/GROUPS.md for the model (member records as ActorDeltas, the
 * laziness invariant, the representative individual) and the lifecycle ops
 * (group.mjs).
 *
 * A group is a LIST of `stacks`, not one prototype: a uniform pack is one
 * stack, a mixed unit (10 swordsmen beside 10 spearmen) is two, each with its
 * own base actor and its own sparse roster.
 */
import { acksCompatStubs, creatureAttackModifiers, savingThrowFields } from "../actor-compat.mjs";
import { unitField } from "../fields.mjs";
import { MODULE_ID } from "../constants.mjs";
import { officerMoraleOf, moraleFromUnitsAbove } from "../org-host.mjs";
import { attackThrowModifiersFor, damageModifiersFor } from "../patches/attack-throw.mjs";
import { commandStatus, inspectionBonus, wouldCycleGroup } from "../group-logic.mjs";
import { boundOptions, clampScore, loyaltyBounds, moraleBounds } from "../score-bounds.mjs";
import { ACTOR_TYPE } from "../vocab.mjs";
import { STOCK_HEALING_DIE, STOCK_HIT_DICE } from "../stock-dice.mjs";

/** A roster member's lifecycle. Records only ever exist for non-pristine bodies. */
export const GROUP_STATE = Object.freeze({
  materialized: "materialized", // has a record, resting in the stack (not on canvas)
  deployed: "deployed", // a token exists for this member right now
  detached: "detached", // promoted out to a standalone actor; no longer a body of this group
  dead: "dead", // a casualty, retained for the after-action report
});

/** What the stack represents. Drives wages, morale, and default collective noun. */
export const GROUP_CATEGORY = Object.freeze({
  mercenary: "ACKS-LIB.group.category.mercenary",
  monster: "ACKS-LIB.group.category.monster",
  specialist: "ACKS-LIB.group.category.specialist",
  follower: "ACKS-LIB.group.category.follower",
});

/** The data model for the group actor sub-type, a list of stacks. */
export default class GroupData extends foundry.abstract.TypeDataModel {
  /**
   * Array paths, so a sheet's FormDataExtended (numeric-keyed objects) round-trips
   * back to arrays. Only `stacks` is form-editable at the top level; each stack's
   * `roster` is written by the lifecycle ops (group.mjs) via explicit array
   * writes, never through the form, so it needs no path here.
   */
  static ARRAY_PATHS = ["stacks"];

  static defineSchema() {
    const { ArrayField, DocumentUUIDField, NumberField, ObjectField, SchemaField, StringField } = foundry.data.fields;
    const int = (initial, opts = {}) => new NumberField({ required: true, integer: true, initial, ...opts });
    const str = (opts = {}) => new StringField({ required: false, blank: true, initial: "", ...opts });
    // Money and wages: null = "not stated" (never 0, which would claim "free").
    const coin = () => new NumberField({ required: false, nullable: true, initial: null, min: 0 });

    /**
     * ONE stack: the prototype every one of its bodies copies, a headcount, and
     * a sparse roster. `template.uuid` points at a WORLD actor (ActorDelta needs
     * a real base to merge onto), minted from `snapshot` on first deploy if
     * absent. Named `template`, not `prototype` — see docs/lib/GROUPS.md, "Why
     * the field is `template`, not `prototype`".
     */
    const stack = () =>
      new SchemaField({
        key: str(), // stable stack id (randomID); lifecycle ops address a stack by it
        template: new SchemaField({
          uuid: new DocumentUUIDField({ required: false, blank: true, nullable: true, initial: null }),
          type: str({ initial: "monster" }), // the base actor's type: monster | character | acks-extras.animal
          label: str(),
          snapshot: new ObjectField(),
          snapshotTime: int(0),
        }),
        size: new SchemaField({
          current: int(0, { min: 0 }), // living bodies in THIS stack
          initial: int(0, { min: 0 }),
          // The dice formula the Roll reads (sizeFromEcology), or last rolled.
          formula: str(),
        }),
        // What the last Roll made of this stack. A null total is a stack no roll
        // sized, whose count a roll leaves alone. See docs/lib/GROUPS.md, "The Roll".
        rolled: new SchemaField({
          total: new NumberField({ required: false, nullable: true, integer: true, initial: null, min: 0 }),
          state: str(), // wandering | lair
          context: str(), // dungeon | wilderness
          noun: str(), // the noun this roll wrote, told from one a hand typed
        }),
        // Troops addendum (skirmish scale). `mounted` bodies count DOUBLE toward
        // the RR 169 command capacity (a platoon is 30 infantry OR 15 cavalry).
        // `baseMorale` is this troop type's RR 166 base; the consumer sets both
        // from the mercenary rules at hire. It is null while the figure is not
        // imported, and `unitMoraleOf` counts a null as adding nothing.
        // Set where the generator made this stack: the recipe part's key and the page
        // that prints it. A blank part is a stack nothing generated, so the field is
        // never null. See docs/lib/GROUPS.md, "A generated stack".
        // The generator's other figures for the stack's bodies, set where it made them
        // and stored for a reader to show: the beast they ride (`{uuid, label, perBody}`,
        // a label alone where no creature stands behind the word), how many carry
        // each optional piece (`{pieceKey: bodies}`), and how many speak the common
        // tongue. Blank is a figure the generator did not write. `rolled` is the count the
        // Roll gave the stack, kept so a count changed by hand reads as one.
        gen: new SchemaField({
          part: str(),
          cite: str(),
          mount: new ObjectField(),
          carry: new ObjectField(),
          speakers: new NumberField({ required: false, nullable: true, integer: true, initial: null, min: 0 }),
          // The bodies the Roll threw for this stack: what a count set by hand is told from.
          rolled: new NumberField({ required: false, nullable: true, integer: true, initial: null, min: 0 }),
          // The count expression the Roll read for this stack, as the roll entry gave it: what
          // the card's die throws again. Blank where the count was no dice or nothing recorded it.
          formula: str(),
          // The dice the die's last throw gave, in the order thrown. Empty until the die is pressed.
          thrown: new ArrayField(new NumberField({ required: true, nullable: false, integer: true })),
        }),
        // A printed hit-point figure every body of this stack takes in place of a
        // roll. Null is a stack whose bodies roll their hit dice.
        fixedHp: new NumberField({ required: false, nullable: true, integer: true, initial: null, min: 1 }),
        // What a feature gave this stack's bodies as a kit: stored here and never read by lib.
        // Empty is a stack given nothing.
        kit: new ObjectField(),
        // What a feature records of the bodies' service (a hired troop's `type`, its `veteran` flag and its `special` kind): stored here and never read by lib.
        // Empty is a stack no feature hired.
        service: new ObjectField(),
        // A morale bonus this stack's bodies hold until world time `until` (an inspection by
        // someone who can train them); `unitMoraleOf` adds it while it stands. Null figures are
        // a stack never inspected.
        inspected: new SchemaField({
          until: new NumberField({ required: false, nullable: true, integer: true, initial: null }),
          bonus: new NumberField({ required: false, nullable: true, integer: true, initial: null, min: -4, max: 4 }),
        }),
        // These bodies are in their lair, out on a map or not (`in-lair.mjs`). Null is as the map says.
        lair: new foundry.data.fields.BooleanField({ required: false, nullable: true, initial: null }),
        mounted: new foundry.data.fields.BooleanField({ initial: false }),
        baseMorale: new NumberField({ required: false, nullable: true, integer: true, initial: null, min: -4, max: 4 }),
        /** The sparse roster: one entry per body that has diverged. See docs/lib/GROUPS.md, "The laziness invariant". */
        roster: new ArrayField(
          new SchemaField({
            key: str(), // randomID, stable for the member's whole life
            ordinal: int(0), // "Swordsman #7" — assigned once within the stack, never reused
            name: str(), // "" → template label + ordinal at display time
            // ActorDelta-shaped sparse override. Validated by ActorDelta when
            // applied to a token, not here — an ObjectField holds it verbatim.
            delta: new ObjectField(),
            // The size a hand gave this body's token, kept across a gather; null is a part
            // nobody set, which the prototype's token supplies.
            tokenSize: new SchemaField({
              width: new NumberField({ required: false, nullable: true, initial: null, positive: true }),
              height: new NumberField({ required: false, nullable: true, initial: null, positive: true }),
              scaleX: new NumberField({ required: false, nullable: true, initial: null }),
              scaleY: new NumberField({ required: false, nullable: true, initial: null }),
            }),
            state: new StringField({ required: true, initial: "materialized", choices: GROUP_STATE }),
            tokenUuid: str(), // while deployed
            actorUuid: str(), // if detached to a standalone actor
            note: str(), // free text for the report ("felled by the ogre")
            // The `gen.carry` row keys this body was given the item of. Each is one slot of that
            // row's share spent for good, whatever later becomes of the item or the body.
            carries: new ArrayField(str()),
            // The mount this body rode out on (`gen.mount`), as a recall found it: its token's delta,
            // hit points included, laid on its next token, and whether it died (a dead mount is not placed again).
            // An empty delta is a mount no recall has stored.
            mount: new SchemaField({
              delta: new ObjectField(),
              dead: new foundry.data.fields.BooleanField({ initial: false }),
            }),
            // What a feature gave this one body as a kit of its own; stored and never read by lib.
            kit: new ObjectField(),
          }),
        ),
      });

    return {
      // Schema-version marker, matching the system + animal convention so a
      // future migration can tell an unmigrated group from a current one.
      // v1 introduced `stacks` (was a single top-level template/size/roster).
      _schemaVersion: new NumberField({ required: true, initial: 1, integer: true, min: 0 }),

      /** The stacks that make up this group: one for a uniform pack, several for a mixed unit. */
      stacks: new ArrayField(stack()),

      /**
       * The organisation chart this group hosts while no faction does: the rows of
       * the units under it, each naming the group that holds its bodies. Empty for a
       * group with no chart. See docs/lib/ORGANISATION.md.
       */
      units: new ArrayField(unitField()),

      /**
       * The displayed collective noun, filled from the monster stat block's
       * ecology or the unit category and always GM-overridable. Blank falls
       * back to a category default. See docs/lib/GROUPS.md, "The collective
       * noun is data".
       */
      noun: str(),

      /**
       * What a seat reads off an encounter's token (REVEAL): the noun alone, or
       * the name and the count. Blank is a group that is no encounter, whose
       * token this module leaves alone. See docs/lib/GROUPS.md, "The reveal".
       */
      reveal: str(),

      /** Unit-level bookkeeping — the mercenary/specialist half. Shared across stacks. */
      unit: new SchemaField({
        category: new StringField({ required: true, initial: "monster", choices: GROUP_CATEGORY }),
        troopType: str(), // keys into the henchmen availability/wages tables
        wageGpEach: coin(),
        wageUnit: str({ initial: "month" }),
        employerUuid: str(),
        locationUuid: str(),
        // The group this one stands inside (a gang inside a warband). Blank is a group
        // inside none. Written by `setParentGroup`; `_preUpdate` refuses a loop from any
        // writer, a hand or a macro included. The walk over it is group-logic's
        // `groupTree`. See docs/lib/GROUPS.md, "A group inside a group".
        parentGroupUuid: str(),
        // The commanding officer (RR 171): a lone leveled actor, not a stack.
        // Only the skirmish-scale bit lives here (uuid + cached morale
        // modifier, so `commandMorale` reads the bonus without loading the officer,
        // and counts it while that officer is up); domain-scale command is the army
        // layer's. The modifier is null while the figure it was read from is not
        // imported, and `commandMorale` counts a null as adding nothing. Signed: a
        // warband modifier may lower morale, so it takes the system's signed
        // character morale range.
        officerUuid: str(),
        officerMoraleBonus: new NumberField({ required: false, nullable: true, integer: true, initial: null, ...boundOptions(moraleBounds(ACTOR_TYPE.character)) }),
        // The commander's level (cached from the officer, or the personally-leading
        // employer) — drives the RR 169 "personally led" command capacity.
        officerLevel: int(0, { min: 0 }),
        // Unit morale / loyalty (mercenary side). The ranges the system gives a
        // monster's morale and a character retainer's loyalty.
        morale: int(0, boundOptions(moraleBounds(ACTOR_TYPE.monster))),
        loyalty: new NumberField({ required: false, nullable: true, integer: true, initial: null, ...boundOptions(loyaltyBounds(ACTOR_TYPE.character)) }),
      }),

      // --- The representative individual. See docs/lib/GROUPS.md, "The
      // representative individual". ---
      ...acksCompatStubs(),
      ...savingThrowFields(),
      hp: new SchemaField({
        hd: new StringField({ required: true, initial: STOCK_HIT_DICE, blank: false }),
        value: new NumberField({ required: true, initial: 4 }),
        max: new NumberField({ required: true, initial: 4 }),
        bhr: new StringField({ required: true, initial: STOCK_HEALING_DIE, blank: false }),
      }),
      damage: new SchemaField({
        mod: new SchemaField({
          missile: new NumberField({ initial: 0 }),
          melee: new NumberField({ initial: 0 }),
        }),
      }),
      details: new SchemaField({
        biography: new StringField({ blank: true, initial: "" }),
        alignment: new StringField({ blank: true, initial: "Neutral" }),
        xp: new NumberField({ initial: 0 }),
        morale: new NumberField({ integer: true, initial: 0, ...boundOptions(moraleBounds(ACTOR_TYPE.monster)) }),
      }),
    };
  }

  /**
   * A group's token is linked from the start: stacks live on the world actor,
   * and an unlinked token would write them to its delta alone. An explicit
   * `actorLink` in the create data stands.
   * @override
   */
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if (allowed === false) return false;
    if (data.prototypeToken?.actorLink === undefined) this.parent.updateSource({ "prototypeToken.actorLink": true });
    return allowed;
  }

  /**
   * Refuses a write of `unit.parentGroupUuid` that would put this group inside
   * itself or inside a group already inside it, whoever writes it, so a hand or a
   * macro cannot close the loop `setParentGroup` refuses. Reads the new parent from
   * the expanded changes core hands over and from a flat dotted key alike. A blank
   * parent, a parent this client cannot see and an update that leaves the parent
   * alone pass.
   * @override
   */
  async _preUpdate(changes, options, user) {
    const allowed = await super._preUpdate(changes, options, user);
    if (allowed === false) return false;
    const path = "system.unit.parentGroupUuid";
    const next = foundry.utils.getProperty(changes, path) ?? changes?.[path];
    if (typeof next === "string" && next && wouldCycleGroup(this.parent.uuid, next)) {
      console.warn(`${MODULE_ID} | refused: ${this.parent.name} cannot stand inside ${next}, which is the group itself or one inside it`);
      return false;
    }
    return allowed;
  }

  /** The attack throw's modifiers from the representative body: its Tweaks adjustment for the attack's kind, then the attack seam's. */
  getAttackThrowModifiers(attackType) {
    return attackThrowModifiersFor(this, attackType, creatureAttackModifiers(this, attackType).attack);
  }

  /** The damage roll's modifiers from the representative body: its Tweaks adjustment for the attack's kind, then the attack seam's. */
  getDamageModifiers(attackType) {
    return damageModifiersFor(this, attackType, creatureAttackModifiers(this, attackType).damage);
  }

  /* -------------------------------------------- */
  /*  Derived views (pure — safe offline)          */
  /* -------------------------------------------- */

  /** Find a stack by its key. */
  stackOf(key) {
    return this.stacks.find((s) => s.key === key) ?? null;
  }

  /** The first stack — the one the representative-individual block mirrors. */
  get primaryStack() {
    return this.stacks[0] ?? null;
  }

  /** A stack's members with a record that are still living bodies. */
  livingRecordedOf(stack) {
    return (stack?.roster ?? []).filter((m) => m.state === "materialized" || m.state === "deployed");
  }

  /**
   * A stack's living bodies that have NO record — the sparse difference. Never
   * negative: a corrupt world where records outnumber the headcount reads as
   * zero pristine rather than a negative count.
   */
  pristineCountOf(stack) {
    return Math.max(0, (stack?.size?.current ?? 0) - this.livingRecordedOf(stack).length);
  }

  /** A stack's casualties retained for the after-action report. */
  deadOf(stack) {
    return (stack?.roster ?? []).filter((m) => m.state === "dead");
  }

  /* --- group-wide aggregates --- */

  /** Total living bodies across every stack. */
  get totalCurrent() {
    return this.stacks.reduce((n, s) => n + (s.size?.current ?? 0), 0);
  }

  /** Total pristine (recordless) bodies across every stack. */
  get totalPristine() {
    return this.stacks.reduce((n, s) => n + this.pristineCountOf(s), 0);
  }

  /** Total casualties across every stack. */
  get totalDead() {
    return this.stacks.reduce((n, s) => n + this.deadOf(s).length, 0);
  }

  /**
   * The invariant that must always hold in EVERY stack: a stack's headcount is
   * never smaller than its living records. Callers assert this after any
   * mutation; the sheet surfaces a warning if a hand-edited world breaks it.
   */
  get invariantHolds() {
    return this.stacks.every((s) => (s.size?.current ?? 0) >= this.livingRecordedOf(s).length);
  }

  /**
   * Unit morale including the commanding officer's RR 171 modifier (skirmish
   *  scale) and the part each unit above it in an organisation chart brings, each
   *  counted only while its officer is up, this group's own included
   *  (`officerMoraleOf`, `moraleFromUnitsAbove`, docs/lib/ORGANISATION.md), held to
   *  the morale range the system gives a character (`moraleBounds`), the
   *  hireling's own score. `unit.morale` carries the employer's leader modifiers
   *  (CHA, Command, led-by-5th …) that the consumer computes; a stack's own
   *  troop-type base is added per stack.
   */
  get commandMorale() {
    const m = (this.unit?.morale ?? 0) + officerMoraleOf(this.parent) + moraleFromUnitsAbove(this.parent);
    return clampScore(m, moraleBounds(ACTOR_TYPE.character));
  }

  /**
   * One stack's effective morale: its troop-type base + the shared leader
   *  modifiers (employer + officer) + the bonus of its inspection while it
   *  stands (read against the world clock; no clock, no bonus), held to the
   *  same range (RR 166). A base not imported at hire is null and counts as
   *  nothing.
   */
  unitMoraleOf(stack) {
    const inspected = inspectionBonus(stack?.inspected, globalThis.game?.time?.worldTime);
    return clampScore((stack?.baseMorale ?? 0) + this.commandMorale + inspected, moraleBounds(ACTOR_TYPE.character));
  }

  /* --- RR 169 command capacity (skirmish "personally led") --- */

  /**
   * Living bodies by arm: the stacks marked mounted are cavalry, the rest
   *  infantry. Each is held to its own count of the rung in force
   *  (`commandStatus`), never converted into the other.
   */
  get troopCounts() {
    return this.stacks.reduce(
      (n, s) => {
        n[s.mounted ? "cavalry" : "infantry"] += s.size?.current ?? 0;
        return n;
      },
      { infantry: 0, cavalry: 0 },
    );
  }

  /**
   * Whether the group is larger than its commander, by the cached commander
   *  level, can personally lead: `{over, rung}` (`group-logic.mjs`
   *  `commandStatus`), or null where `rungs` holds nothing imported. The rungs
   *  are passed in because the figures are the Judge's imported ones and this
   *  model holds none. A group with troops but no commander is over by
   *  definition. See docs/lib/DECISIONS.md, "The command capacity is read off
   *  the page, all three rungs".
   */
  commandStatus(rungs) {
    return commandStatus(this.troopCounts, this.unit?.officerLevel ?? 0, rungs);
  }
}
