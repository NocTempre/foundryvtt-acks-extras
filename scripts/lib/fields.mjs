/* global foundry */
/**
 * DataModel field-builders for the shared ACKS vocabulary. Foundry-only (they
 * touch `foundry.data.fields`), but every builder is a lazy function so the
 * module still evaluates in Node — `foundry` is only dereferenced when a model
 * is actually defined (at `init` or later). The abilities effect model is built
 * from these.
 */
import {
  choicesOf,
  ALIGNMENTS,
  ATTRIBUTES,
  INFLUENCE_TONES,
  SCOPE_ALIGNMENT_MODES,
  SCOPE_ALIGNMENT_REFERENCES,
  DAMAGE_TYPES,
  EFFECT_KEYS,
  CONDITION_KEYS,
  MOVEMENT_TYPES,
  SWAP_STEPS,
  VISION_TYPES,
  SENSE_TYPES,
  NATURAL_WEAPONS,
  EFFECT_TYPES,
  EFFECT_MODES,
  EFFECT_SUBJECTS,
  PROFICIENCY_DOMAINS,
  PROFICIENCY_BREADTH,
  SPELL_LIKE_FREQ,
  HEAL_KINDS,
  SUMMON_FORMATS,
  CONTROL_KINDS,
  CONTROL_ENDS,
  RESOURCE_KINDS,
  ROLL_TYPES,
  ROLL_SECRECY,
  THROW_TYPES,
  TIME_UNITS,
  REROLL_KEEP,
  OUTCOME_TRIGGERS,
  VALUE_SCALES,
  VALUE_KINDS,
  VALUE_ROUNDING,
  RUNG_OUTCOMES,
  SAVE_EFFECTS,
  EFFECT_DELIVERIES,
  EFFECT_LASTS,
  EFFECT_RECURRENCES,
  EFFECT_RECUR_MOMENTS,
  EFFECT_RECUR_SAVES,
  EFFECT_RECUR_TARGETS,
  REACH_PULSES,
  REACH_SELF,
  REACH_SIDES,
  REACH_UNITS,
} from "./vocab.mjs";
import { LIGHT_LEVELS } from "./light.mjs";
import { ATTACK_KINDS } from "./conditions.mjs";
import { OCCUPANT_KIND } from "./place-logic.mjs";
import { worded } from "./words.mjs";

const F = () => foundry.data.fields;

/* --- leaf helpers (the same builders scripts/monsters/monster-extras.mjs uses) --- */
/** An optional, nullable number field that starts as null. */
export const num = (opts = {}) => new (F().NumberField)({ required: false, nullable: true, initial: null, ...opts });

/** An optional string field that may be blank and starts as "". */
export const str = (opts = {}) => new (F().StringField)({ required: false, blank: true, initial: "", ...opts });

/** A boolean field starting as `initial`. */
export const bool = (initial = false) => new (F().BooleanField)({ initial });

/**
 * A REQUIRED integer that always holds a value — the counterpart to `num` for
 * fields the system writes concrete integers into (stub attack/initiative,
 * counts, indices). It lives here beside num/str so no data file defines its own.
 */
export const int = (initial = 0, opts = {}) =>
  new (F().NumberField)({ required: true, nullable: false, integer: true, initial, ...opts });

/** An optional HTML field that may be blank and starts as "". */
export const html = () => new (F().HTMLField)({ required: false, blank: true, initial: "" });

/** An optional string field restricted to the keys of `enumObj`, blank allowed. */
export const choice = (enumObj, opts = {}) =>
  new (F().StringField)({ required: false, blank: true, initial: "", choices: choicesOf(enumObj), ...opts });

/** A set field of strings restricted to the keys of `enumObj`. */
export const choiceSet = (enumObj) => new (F().SetField)(new (F().StringField)({ choices: choicesOf(enumObj) }));
/** A list of ability refs (def.prof.x / def.power.x). */
export const refList = () => new (F().ArrayField)(new (F().StringField)({ blank: false }));
/** A list of authored words (a school, an element, a save category), none blank. */
export const wordList = () => new (F().ArrayField)(new (F().StringField)({ blank: false }));

/**
 * One occupant — a living thing recorded on a place's roster, or on a
 * faction's membership: a REFERENCE (uuid), denormalised with name and image.
 * See docs/lib/PLACES.md, "Occupancy: two sources, one list, stored wins".
 * `place-logic.mjs`'s `OCCUPANT_KIND` is the `kind` vocabulary; `place.mjs`'s
 * `occupantRow` builds a row from a live actor. `more` adds a holder's own fields.
 */
export function occupantField(more = {}) {
  const { SchemaField, StringField, BooleanField, ArrayField } = F();
  return new SchemaField({
    uuid: str(),
    name: str(),
    img: str(),
    kind: new StringField({ required: true, initial: OCCUPANT_KIND.ACTOR, choices: Object.values(OCCUPANT_KIND) }),
    // A group row counts its whole count: a platoon billeted at an inn is 30
    // people asleep in it, and an emptied group counts none. The figure is what
    // the row was written with; a reader reads the group's count again
    // (group-logic.mjs `liveRows`).
    quantity: int(1),
    ownerUuid: str(), // who put it here / whose it is; "" = the holder's own
    // Caller-supplied at placement (lib's `occupantRow` / `addOccupant`
    // option bag), and kept when a stored row absorbs its derived duplicate.
    notes: str(),
    // The hit points a page prints for the row's bodies, one figure each in
    // order (a single figure is a list of one), and the dice a page prints for
    // its count (`quantity` holds a whole count). Blank where the page prints
    // none; they are the figures a placement starts from, never read as a rule.
    hp: new ArrayField(int(1, { min: 1 })),
    formula: str(),
    // These bodies are in their lair here: the row's die reads the in-lair line. Null is as the map says.
    lair: new BooleanField({ required: false, nullable: true, initial: null }),
    // Display gating only, never a security boundary — the same ruling storage
    // makes about attribution. A row that must genuinely stay secret belongs
    // on a GM-owned document.
    hidden: new BooleanField({ initial: false }),
    ...more,
  });
}

/**
 * One row of an organisation chart, kept in a `units` list on a faction or on a
 * group (docs/lib/ORGANISATION.md). `key` names the row and `parentKey` the row
 * it stands under, blank for a root; `holderUuid` names the group (or lone actor)
 * holding the row's bodies, and a blank holder is an empty row, waiting to be
 * decided like an open language slot. `kind` is the unit word an import read,
 * so an empty row knows what a Roll makes of it; it is data and never a choice.
 * `gen` is an object lib stores and never reads: the generating feature keeps
 * there whatever a later Roll of an empty row needs.
 */
export function unitField() {
  const { SchemaField, BooleanField, ObjectField } = F();
  return new SchemaField({
    key: str(),
    parentKey: str(),
    label: str(),
    holderUuid: str(),
    kind: str(),
    notes: str(),
    hidden: new BooleanField({ initial: false }),
    gen: new ObjectField(),
  });
}

/**
 * A level-dependent value, by `kind`: flat, per level, breakpoints, a borrowed
 * class progression, or one keyed on another scale.
 */
export function levelValueField() {
  const { SchemaField, ArrayField } = F();
  return new SchemaField({
    kind: choice(VALUE_KINDS, { initial: "flat" }),
    flat: num(),
    base: num(),
    per: num(),
    // Shared by `breakpoints` and `conditional`: for the latter `atLevel` reads
    // "at this value of `on`" rather than at this class level.
    //
    // A rung is not always a number: a printed progression may run rungs the
    // character cannot act on and rungs reached without a throw. So a rung may
    // DECLARE its outcome (`auto`, `none`; blank is a target) and carries the
    // cell's printed text for display. `text` is what the page says; `outcome`
    // is the only part a machine acts on.
    //
    // A Judge's edit of a rung is marked on it (`rung-ladder.mjs`): `hand` is
    // "edited" or "added", `was` and `wasAt` the figure and level an edit
    // replaced. They are display only; nothing resolves from them.
    breakpoints: new ArrayField(
      new SchemaField({
        atLevel: num({ integer: true }),
        value: num(),
        outcome: choice(RUNG_OUTCOMES),
        text: str(),
        hand: str(),
        was: num(),
        wasAt: num({ integer: true }),
      }),
    ),
    on: choice(VALUE_SCALES), // conditional: which scale the ladder is keyed on
    // Fractional per-level values are printed with their rounding; without
    // this a half-per-level value resolves to a fraction the rule never produces.
    round: choice(VALUE_ROUNDING),
    // WHOSE table, as a class KEY — the four chassis, or any class document the
    // world holds. Not a closed enum: a value outside a closed list is
    // silently rewritten to the first one, so choosing a real class stored
    // `fighter`.
    as: str(),
    // WHICH of that class's ladders — blank means its attack bands. See
    // docs/lib/DECISIONS.md, "A borrowed progression can name its ladder".
    table: str(),
    // The FRACTION of class level the borrowed table is read at, as the page
    // writes it — a numerator over a denominator. It is data because which
    // fraction a rule uses is printed: enumerating the ones some book happens
    // to state would transcribe those rules and still miss the next one.
    atLevelNum: num({ integer: true }),
    atLevelDen: num({ integer: true }),
  });
}

/**
 * ONE named roll an ability offers — an ability is not always one roll, so a
 * single `rollTarget` cannot hold every throw it makes. Everything in this
 * shape — the label, the target, the progression, the qualifier — is read
 * from the reader's own book.
 */
export function rollField() {
  const { SchemaField } = F();
  return new SchemaField({
    key: str(), // stable within the ability, so a macro can name one roll
    label: str(), // what the roll is called
    formula: str(), // "1d20"
    // The three comparisons core knows, plus `measure` — a throw with nothing
    // to beat, whose result IS the answer. Never written to core's own
    // `system.rollType`, whose choices are three.
    rollType: choice(THROW_TYPES, { initial: "above" }),
    target: levelValueField(), // flat, per-level, or a rank ladder — none on a measure
    scale: choice(VALUE_SCALES, { initial: "level" }), // what `target` is keyed on
    // An ability score the character adds to this throw. `key` is an
    // ATTRIBUTES key (`system.scores` path); blank means no score. `times`
    // multiplies the modifier (1 for a plain score term). Kept on the ROLL
    // rather than in the formula, so every surface reads the same number.
    score: new SchemaField({
      key: choice(ATTRIBUTES),
      times: num({ initial: 1 }),
    }),
    condition: str(), // when it applies, when that is not unconditional
    // Who reads the result. Blank follows the ability's Blind roll; "open" opens
    // one throw of a blind ability.
    secrecy: choice(ROLL_SECRECY),
    // What the throw takes, stated only with an amount above zero and a unit.
    // Shown on the card; the throw never moves the world clock.
    duration: new SchemaField({ amount: num(), unit: choice(TIME_UNITS) }),
    note: str(),
  });
}

/** An array field of `rollField` entries. */
export const rollsField = () => new (F().ArrayField)(rollField());

/**
 * A pointer to a spell: the core system's spell item by uuid, the importer's
 * entry id where the spell was imported, and the printed name as the fallback
 * when neither resolves. Enough to link and display; it models nothing about
 * the spell itself — the spell primitive is `magic/spell-extras.mjs`, which
 * uses this for a reversal's other half (`reverseOf`).
 */
export function spellRefField() {
  return new (F().SchemaField)({
    uuid: str(), // core spell Item uuid, once one exists in the world
    // The importer's entry id (`flags.acks-extras.cookbook.id`), which
    // survives a reimport where a uuid does not.
    cookbookId: str(),
    name: str(), // printed name — the fallback when no item is linked
  });
}

/* --- Defenses: immunities / resistances / susceptibilities (shared w/ monsters) --- */
/**
 * The defences an ability or monster carries: `immunities`, `resistances` and
 * `susceptibilities`, each a band of damage types, effects and conditions with
 * the mundane/extraordinary and silver-flaw flags. A susceptibility also
 * carries the creature's own two figures, `factor` (the multiple of damage it
 * takes) and `save` (the signed modifier to its saving throw), blank until
 * read: `defenses.mjs` applies them, and neither has a default.
 */
export function defensesField() {
  const { SchemaField } = F();
  const band = (figures = {}) =>
    new SchemaField({
      damage: choiceSet(DAMAGE_TYPES),
      effects: choiceSet(EFFECT_KEYS),
      conditions: choiceSet(CONDITION_KEYS),
      mundane: bool(), // only harmed by extraordinary
      extraordinary: bool(), // only harmed by mundane
      // RR ch.6's common flaw: silver counts as magic against this defence, so
      // a silver weapon deals extraordinary damage. Meaningless on a
      // susceptibility, which is a weakness rather than a defence.
      silverFlaw: bool(),
      // Printed qualifiers the closed sets cannot carry ("except from its own
      // kind", a named spell). Prose for the reader; the sets are the machine's.
      note: str(),
      ...figures,
    });
  return new SchemaField({
    // `incorporeal`: a natural or non-magical weapon deals it mundane damage, whatever the weapon's own quality (MM p. 18).
    immunities: band({ incorporeal: bool() }),
    resistances: band(),
    susceptibilities: band({ factor: num(), save: num() }),
  });
}

/* --- Movement / senses / vision (shapes shared w/ monster Speed & Senses) --- */
/**
 * An array of Speed-table rows: the ACKS split of encounter/combat speed (⅓ of
 * running) and running speed, whether a flyer can hover, and the miles a day
 * travelled in the mode. `num()` is
 * nullable, so a blank cell reads as "unspecified", never a real 0.
 */
export const speedsField = () =>
  new (F().ArrayField)(
    new (F().SchemaField)({
      type: choice(MOVEMENT_TYPES, { initial: "land" }),
      combat: num({ integer: true }),
      run: num({ integer: true }),
      hover: bool(false),
      expedition: num(),
    }),
  );
/** An array of senses, each a sense type with an optional range and note. */
export const sensesField = () =>
  new (F().ArrayField)(
    new (F().SchemaField)({ type: choice(SENSE_TYPES, { initial: "acuteHearing" }), range: num({ integer: true }), note: str() }),
  );
/** A set of vision types. */
export const visionField = () => choiceSet(VISION_TYPES);

/**
 * A figure a row names instead of stating: `{value, doc, table, row, figure}`.
 * The row's own `value` wins where it holds one; otherwise the figure is read
 * LIVE from the registered table at the moment of use (`resolveFigure`,
 * `aura-reach-logic.mjs`), so an edit of the table
 * reaches every row naming it and no figure sits on the item. Blank, it
 * resolves to nothing. `value` is text because a figure may be a number or a
 * dice formula; a reader parses what it needs.
 */
export function figureRefField() {
  return new (F().SchemaField)({
    value: str(),
    doc: str(),
    table: str(),
    row: str(),
    figure: str(),
  });
}

/**
 * One typed effect primitive: a wide, all-optional schema whose `type` says
 * which of its fields apply.
 */
export function effectField() {
  const { SchemaField } = F();
  // One branch of an `anyOf` disjunction: the target-side clauses and never a
  // `sign` mode, since a branch decides applies or fails and no more.
  const scopeBranch = () =>
    new SchemaField({
      vsKinds: refList(),
      vsAlignment: choice(ALIGNMENTS),
      vsAlignmentOf: choice(SCOPE_ALIGNMENT_REFERENCES),
      vsAlignmentMode: choice(SCOPE_ALIGNMENT_MODES, { initial: "gate" }),
      vsEnemy: bool(),
    });
  return new SchemaField({
    type: choice(EFFECT_TYPES, { initial: "modifier" }),
    // modifier / throw
    target: str(), // a MODIFIER_TARGETS key, or a save/proficiency name
    value: levelValueField(),
    forWhat: str(), // the activity a throw/modifier applies to ("Dungeonbashing")
    // WHOSE roll this modifies. Without it, a penalty the ability imposes on
    // its victims is indistinguishable from one the character suffers, which
    // inverts the ability. Defaults to self, so existing effects are unchanged.
    appliesTo: choice(EFFECT_SUBJECTS, { initial: "self" }),
    // WHICH of the ability's throws this modifier belongs to, by that throw's
    // key — the throw's own name is the guard, not `condition`'s prose. See
    // docs/abilities/DECISIONS.md, "A modifier must name what it modifies,
    // and may name the throw". Blank means not scoped to a single throw.
    appliesToRoll: str(),
    roll: str(), // e.g. "1d20"
    rollType: choice(ROLL_TYPES),
    /* --- attributeSubstitution ---
     * `attribute` is applied INSTEAD OF `insteadOf` on `target`. Both are
     * ATTRIBUTES keys, which are the core system's own score paths, so a
     * consumer swaps `system.scores[insteadOf].mod` for
     * `system.scores[attribute].mod` without a translation table. The rule is
     * always narrowed in prose (by weapon size, or to the weapons the
     * character is proficient with) — that narrowing lives in `condition`, as
     * it does for every other effect. */
    attribute: choice(ATTRIBUTES),
    insteadOf: choice(ATTRIBUTES),
    // progressionAs — a skill that advances as another class's. A class KEY on
    // the same terms as a progression target's: the four chassis, or any class
    // the world publishes. A closed enum rewrote every non-chassis class to
    // `fighter` on save, so an ability that progressed as a craftpriest stored
    // that it progressed as a fighter. The fraction of class level is the
    // `atLevelNum` over `atLevelDen` pair, as on a progression target.
    as: str(),
    atLevelNum: num({ integer: true }),
    atLevelDen: num({ integer: true }),
    // proficiencyGrant (weapon/armor/fighting-style proficiency)
    domain: choice(PROFICIENCY_DOMAINS),
    breadth: choice(PROFICIENCY_BREADTH), // unrestricted / broad / narrow / restricted
    group: str(), // weapon group / armor weight / fighting-style name (empty when unrestricted)
    // limitation / drawback (a restriction on ANY ability; numeric penalties reuse target+value)
    restriction: str(), // prohibition or behavioral drawback ("may not use shields")
    // immunity / resistance / susceptibility
    damage: choiceSet(DAMAGE_TYPES),
    effects: choiceSet(EFFECT_KEYS),
    conditions: choiceSet(CONDITION_KEYS),
    // sense / movement — NOTE `movementMode` is deliberately not called `mode`:
    // `mode` below is the combination mode (add|replace|set), and two fields of
    // the same name in one schema silently lose one of them.
    sense: choice(SENSE_TYPES),
    vision: choice(VISION_TYPES),
    movementMode: choice(MOVEMENT_TYPES),
    range: num({ integer: true }),
    // naturalAttack
    routine: str(),
    naturalWeapon: choice(NATURAL_WEAPONS),
    // spellLike / spellcastingMod. `spell` is the printed name; `spellRef`
    // points at the spell document once one exists — readers take the ref's
    // name where it is set and fall back to the string.
    spell: str(),
    spellRef: spellRefField(),
    frequency: choice(SPELL_LIKE_FREQ),
    // The phrase the importer read for a `printed` frequency, as the Judge's copy prints it.
    frequencyText: str(),
    // How long a `printed` frequency keeps a spent use out, in a time unit; blank is not known (abilities/uses.mjs).
    wait: num({ integer: true, min: 0 }),
    waitUnit: choice(TIME_UNITS),
    // A `capability` row that gives its bonuses to allies leaves out one in melee (abilities/ally-power.mjs).
    notEngaged: bool(),
    castingTime: str(),
    school: str(),
    casterLevelDelta: num({ integer: true }),
    // What a `spellcastingMod` row narrows on, beside `school`, `spell` and
    // `spellRef`: the spell's schools and elements (authored words, folded
    // when matched), whether the ability copies' pooled picks name one of the
    // spell's elements or schools (`bySelection`), the categories of save a
    // `save` row concerns, and, on a `damage` row, whether its size is per die
    // of the scaled formula (`perDie`). Fields AND; members of one list OR.
    schools: wordList(),
    elements: wordList(),
    bySelection: bool(),
    saveCategories: wordList(),
    perDie: bool(),
    // A `swapWaiver` row: the step it waives, and whether the page was read as waiving it.
    waives: choice(SWAP_STEPS),
    waived: bool(),
    // Spell kinds (`domain: "spell"` in EFFECT_TYPES). `roll` carries the dice
    // a damage or heal effect rolls; `damage` its damage types; `amount` a
    // summon's creature count and `value` its Hit Dice; `ref` the creature.
    healKind: choice(HEAL_KINDS),
    // Cast behaviour of a spell row:
    // `saveEffect` overrides the spell's `save.effect` for this row (blank
    // inherits it); `delivery` is the attack throw the caster must land first;
    // `extraordinary` is the damage's printed mark, null where nothing read
    // it (a missed capture is not a "no"); `lasts` and `recur` say whether the
    // row is spent in the cast or runs with the spell; `pick` names a choice
    // group of which the caster takes one row; `reversed` marks the reverse
    // form's rows; `max` is the ceiling on a damage or heal row's instance
    // count, its `value`. `origin` is "register" on a
    // row the importer wrote, and cleared when a Judge edits it, which is how
    // a repair tells the two apart. `unread` lists the fields a capture missed.
    // `key` names the row for the life of the spell: the register authors one
    // on each row it writes (a module word, unique within the spell), and a row
    // a Judge adds gets `_` and a random id, which no register key can equal. A
    // repair matches a stored row to the register's by it.
    // `pickOption` names the option of the `pick` group a row belongs to (rows
    // sharing both are one option). `recurAt`, `recurSave` and `recurTarget` say
    // where a recurring row resolves, what its bearer throws first and who it
    // meets; `rounds` is the dice formula a `rounds` lasting counts, and
    // `exemptSizeFrom` the monsters size key at or above which a target is
    // exempt from this row; the importer locates both from the page.
    key: str(),
    pickOption: str(),
    recurAt: choice(EFFECT_RECUR_MOMENTS),
    recurSave: choice(EFFECT_RECUR_SAVES),
    recurTarget: choice(EFFECT_RECUR_TARGETS),
    rounds: str(),
    exemptSizeFrom: str(),
    // `exemptSizeOver` is the size key a target must be strictly above to be
    // exempt (`exemptSizeFrom` is at or above); the importer locates it too.
    exemptSizeOver: str(),
    // The Hit Dice this row alone reaches: `hdCap` the most a target may have, `hdBelow` the figure
    // it must stay strictly under (`cast-gates.mjs`; the spell's own pair is `target`'s).
    hdCap: levelValueField(),
    hdBelow: levelValueField(),
    // How long an `own` lasting stands, apart from the spell's duration: so many of a unit, or as many for each caster level.
    lastsFor: new SchemaField({ value: num({ integer: true, min: 0 }), unit: choice(TIME_UNITS), perLevel: bool() }),
    // The creature kinds a damage row's amount is multiplied against, and by how much.
    timesVs: new SchemaField({ times: num({ min: 0 }), kinds: wordList() }),
    // `attackKinds` narrows a row to the kinds of attack made against the
    // bearer, or by the bearer on an attack part (`conditions.mjs`
    // `ATTACK_KINDS`); blank is every kind.
    attackKinds: choiceSet(Object.fromEntries(ATTACK_KINDS.map((kind) => [kind, kind]))),
    // `ownSave` marks a modifier on the saving throw made against the spell
    // itself, tested per saver at that throw (`roll-mods.mjs` `ownSaveParts`).
    ownSave: bool(),
    // `pickKind` marks a row whose creature kind the caster picks at the cast.
    pickKind: bool(),
    // `endsOn` lists what the record this row writes ends on (`ends-on.mjs`
    // `ENDS_ON_CAUSES`); `untimed` lists the condition keys the
    // row writes with no clock of their own.
    endsOn: wordList(),
    untimed: wordList(),
    saveEffect: choice(SAVE_EFFECTS),
    delivery: choice(EFFECT_DELIVERIES),
    extraordinary: new (F().BooleanField)({ required: false, nullable: true, initial: null }),
    origin: str(),
    reversed: bool(),
    lasts: choice(EFFECT_LASTS),
    recur: choice(EFFECT_RECURRENCES),
    pick: str(),
    // The invocation levels a spell row applies at, both inclusive: a blank side
    // is open, and neither set means every level (`vocab.mjs`
    // `rowInInvocationRange` is the reader).
    invocationFrom: num({ integer: true }),
    invocationTo: num({ integer: true }),
    max: levelValueField(),
    // On a summon row: whether `max` is the creatures' Hit Dice together, not their count.
    maxHd: bool(),
    // What a damage or heal row adds to each roll, and the most it may add (`cast-instances.mjs` `rollBonusOf`).
    rollBonus: levelValueField(),
    rollBonusMax: levelValueField(),
    // How many times over a damage row's dice are rolled for each hit of its attack throw, and the most (`cast-instances.mjs` `thrownRow`).
    throwDice: levelValueField(),
    throwDiceMax: levelValueField(),
    unread: new (F().ArrayField)(new (F().StringField)({ blank: false })),
    summonFormat: choice(SUMMON_FORMATS),
    control: choice(CONTROL_KINDS),
    // What becomes of the creatures when the summoner's control ends (`magic-vocab.mjs` `CONTROL_ENDS`); blank reads as `stays`.
    controlEnd: choice(CONTROL_ENDS),
    // A light row's reach in feet, by band (`light.mjs` `MAGIC_LIGHT_BANDS`).
    // Each band is blank until typed or imported, and a blank band sheds nothing.
    lightBands: new SchemaField({
      daylight: num({ integer: true, min: 0 }),
      bright: num({ integer: true, min: 0 }),
      dim: num({ integer: true, min: 0 }),
    }),
    // resource / economic
    resource: choice(RESOURCE_KINDS),
    action: choice(worded("ACKS-LIB.enum.resourceAction.", { spend: {}, gain: {} })),
    amount: num(),
    unit: str(),
    period: str(),
    // Relational: depend on / grant / alter OTHER abilities. See
    // docs/lib/API.md, "Relational effects — requires / grants / modifies,
    // stacking and chaining".
    ref: str(),
    // The name of the document `ref` points at, as the import materialized it
    // (a summon row's creature). A label to read, never a key: nothing matches on it.
    name: str(),
    refs: refList(),
    ifHas: refList(),
    mode: choice(EFFECT_MODES),
    stacksWith: refList(),
    notStacksWith: refList(),
    choose: num({ integer: true }),
    // Scoping: WHEN this modifier applies to a particular roll — the parts a
    // machine can decide, resolved by `scopeApplies()` in vocab.mjs. See
    // docs/lib/API.md, "Scoping — when a modifier applies".
    vsKinds: refList(),
    vsAlignment: choice(ALIGNMENTS),
    vsAlignmentMode: choice(SCOPE_ALIGNMENT_MODES, { initial: "gate" }),
    // `source` reads the alignment of whoever the effect comes from instead of
    // a fixed `vsAlignment`; `vsEnemy` applies only against the source's
    // enemy; `anyOf` is a disjunction ANDed with the clauses above.
    vsAlignmentOf: choice(SCOPE_ALIGNMENT_REFERENCES),
    vsEnemy: bool(),
    anyOf: new (F().ArrayField)(scopeBranch()),
    tones: new (F().ArrayField)(new (F().StringField)({ choices: choicesOf(INFLUENCE_TONES) })),
    optionalRule: str(),
    // Kicker: a rider that fires on a good enough total. See docs/lib/API.md,
    // "Scoping — when a modifier applies" (`kickerAt`/`kickerNote`).
    kickerAt: num({ integer: true }),
    kickerNote: str(),
    // reroll: "roll twice and keep the better". See docs/lib/API.md, "Rerolls".
    keep: choice(REROLL_KEEP),
    times: num({ integer: true }),
    // outcome: "on a roll of X, Y happens". See docs/lib/API.md, the
    // "Roll outcomes" bullet under Vocabulary.
    trigger: choice(OUTCOME_TRIGGERS),
    naturalMax: num({ integer: true }),
    belowFraction: num(),
    consequence: str(),
    // companion: a creature the ability confers. See docs/lib/API.md,
    // "Companions".
    actorUuid: str(),
    // Gate: the structured form of WHEN a modifier stands, decided against the
    // character's state by the evaluator `lib/typed-modifiers.mjs`
    // `registerGate` holds for `kind` (equipment's `lightlyEquipped`,
    // `activeStyle`, `specializedStyle` and `armourCeiling`, lib's `status`,
    // `noStatus` and `light`, and the four of `roll-gate-kinds.mjs`). `leading` has no evaluator: a
    // leader's command reads it (`henchmen/rules/troop-capability.mjs`). The arguments are read off the
    // ability's own page by the import; one it did not read leaves the gate
    // undecided, and the modifier is listed rather than applied. A `light` gate
    // is read at the roll, from the roller's token (`registerGate`'s `at: "roll"`),
    // and the four attack-moment gates from the attack's own context.
    // See docs/lib/API.md, "Typed modifiers".
    gate: new SchemaField({
      kind: str(),
      light: choice(Object.fromEntries(LIGHT_LEVELS.map((level) => [level, level]))), // the dimmest level that satisfies it
      armourMax: str(), // an armour rung: unarmored, veryLight, light, medium, heavy
      // A shield also breaks an `armourCeiling` limit. Null where nothing says
      // so, so a row that never named it stores no verdict either way.
      noShield: new (F().BooleanField)({ required: false, nullable: true, initial: null }),
      loadMax: num(), // in stone
      style: str(), // a fighting-style key
      status: str(), // a status id: held for `status`, not held for `noStatus`
      // The roll gates of `roll-gate-kinds.mjs`, each figure read off the page by the import:
      condition: wordList(), // targetCondition: condition ids of the conditions catalogue, any of
      round: new (F().SchemaField)({ from: num({ integer: true }), to: num({ integer: true }) }), // combatRound: rounds from..to; one bound alone is open-ended, both equal is one round
      ratio: num(), // outnumbering: how many times the other side's count
      side: str(), // outnumbering: "against" reads the opposing side outnumbering the bearer's
      band: wordList(), // rangeBand: melee, short, medium or long, any of
      ambush: bool(), // ambush: the row counts only on an ambush
      // A status gate on a record's part that belongs to one occasion (the daily
      // save an enervated creature makes) holds only where the roller names
      // that occasion; `partHolds` leaves it pending otherwise.
      occasion: bool(),
    }),
    // A live reach (`aura-reach-logic.mjs`): the radius, who of those inside it counts
    // and when it acts. Null on every row that has none. The ability and carried-item
    // row editors edit part of it (`reach-edit.mjs`); the rest is kept as it stands,
    // and a row cleaned without one stays without.
    reach: new SchemaField(
      {
        radius: figureRefField(),
        // The figures a pulse reads when it acts, each a live reference: the save asked of a
        // subject, how long a pass holds, how many turns a failed save's condition lasts (a row
        // with none keeps it to the subject's next turn start), the size of the part a held or
        // action row writes, and the rolls (`REACH_ON`: the `ROLL_MODS_ON` keys and `morale`)
        // that part rides on.
        save: figureRefField(),
        immunity: figureRefField(),
        lasts: figureRefField(),
        modifier: figureRefField(),
        // The share of an amount a passed save takes off, a decimal (`item-run-logic.mjs` `burstAmount`), read live like the rest.
        fraction: figureRefField(),
        // Whether the reach's subjects are the bearer's engaged opponents (`engagementHolds`).
        engaged: bool(),
        on: wordList(),
        // Whether the raised Region is drawn for everyone, not the Judge alone. The import writes it false.
        showReach: bool(),
        // What the `save` part the modifier writes is narrowed to: the conditions catalogue's
        // circumstance word it holds under and whether only against magic. Both read off the
        // ability's own page by the import; a throw that names no circumstance is told of the
        // part and never has it added.
        saveWhen: new SchemaField({ when: str(), magical: bool() }),
        filter: new SchemaField({
          kinds: wordList(),
          exceptKinds: wordList(),
          side: choice(REACH_SIDES, { initial: "any" }),
          unit: choice(REACH_UNITS, { initial: "any" }),
          // Whether the bearer is a subject of its own reach. Every import writes `no`.
          self: choice(REACH_SELF, { initial: "no" }),
        }),
        pulse: choice(REACH_PULSES),
      },
      { required: false, nullable: true, initial: null },
    ),
    // shared
    condition: str(), // free-text situational qualifier (when no structured form fits)
    note: str(),
  });
}

/** An array field of `effectField` entries. */
export const effectsField = () => new (F().ArrayField)(effectField());
