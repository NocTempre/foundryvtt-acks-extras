// @ts-check
/** This module's id, the key of its flag scope and the prefix of its sub-types. */
export const MODULE_ID = "acks-extras";

/** The picture the importer gives an item it mints with no picture of its own; a surface that draws an item reads it as "no picture". */
export const MINTED_ITEM_IMG = "icons/containers/bags/sack-leather-tan.webp";

/**
 * The picture a GENERATED document gets by its kind — a monster's attack, a
 * spoil, a grid row, an ability with no register entry behind it. Never
 * `icons/svg/*`: those flat greys are Foundry's default, the state the icon
 * ledger (register/_icons.json) exists to clear. ATTACK is a slash, not a
 * sword, because one payload carries a wielded weapon and a claw.
 */
export const DEFAULT_IMG = Object.freeze({
  ATTACK: "icons/skills/melee/strike-slashes-orange.webp",
  WEAPON: "icons/weapons/swords/sword-guard-bronze.webp",
  ARMOR: "icons/equipment/chest/breastplate-layered-steel.webp",
  SHIELD: "icons/equipment/shield/heater-steel-worn.webp",
  ABILITY: "icons/sundries/books/book-worn-brown.webp",
  ITEM: MINTED_ITEM_IMG,
});

/** The picture an abstract actor is made with when its maker names none, by type: core's own. A window reads it as "no picture". */
export const MADE_WITH_IMG = Object.freeze({ [`${MODULE_ID}.faction`]: "icons/svg/hanging-sign.svg", [`${MODULE_ID}.location`]: "icons/svg/house.svg" });

/** Core's item bag icon, by path: the picture a row that draws an item shows where the item has none of its own (or wears the minted one). */
export const ITEM_BAG_IMG = "icons/svg/item-bag.svg";

/** The root of the lib subsystem's lang keys. */
export const LANG_PREFIX = "ACKS-LIB";

/**
 * Flag key under `flags["acks-extras"]` holding the gear model (slots, worn
 * location, retrieval cost). Declared here rather than beside the DataModel
 * because the pure predicates in `item-model.mjs` read the flag without ever
 * instantiating the model, and both must name it once.
 */
export const FLAG_GEAR = "gear";

/**
 * Flag key under `flags["acks-extras"]` on an Active Effect holding the roll
 * modifiers the record carries (`roll-mods.mjs`): `{id, label, cite,
 * sourceAlignment, parts}`. Named here because the feature that writes it and
 * the library that reads it at the roll both name it.
 */
export const FLAG_ROLL_MODS = "rollMods";

/**
 * The field a character's carried load is stored in, in sixths of a stone. Core
 * rebuilds the whole `system.encumbrance` after effects apply, so a change here
 * is never read from the field: `effectLoad6` (`capacity.mjs`) reads the
 * changes and the encumbrance wrapper adds them. Named here because the writer
 * of such a change (`wounds.mjs`) and its reader both name it.
 */
export const LOAD6_KEY = "system.encumbrance.value6";

/**
 * Flag key under `flags["acks-extras"]` on an Active Effect that a wearable
 * item transfers: when set, the effect applies while the item is carried and
 * worn alike (`patches/worn-effects.mjs`).
 */
export const FLAG_WHILE_CARRIED = "whileCarried";

/**
 * Flag key under `flags["acks-extras"]` on an Active Effect that lasts a number
 * of one combatant's turns inside one fight (`turn-life.mjs`): `{combatId,
 * combatantId, edge, count, seen}`. Named here because the feature that writes
 * the record and the tracker that lifts it both name it.
 */
export const FLAG_TURN_LIFE = "turnLife";

/**
 * Flag key under `flags["acks-extras"]` on an Active Effect that holds damage
 * to land on its bearer after a count of its turns (`delayed-damage.mjs`):
 * `{combatId, combatantId, edge, count, seen, amount|formula, source, cite}`, or
 * `{dueAt, amount|formula, source, cite}` on the world clock.
 * Its own key and never `FLAG_TURN_LIFE`: the tracker deletes a turn-life record
 * as it comes due, before anything could apply the damage.
 */
export const FLAG_DELAYED_DAMAGE = "delayedDamage";

/**
 * Token flag opting a token out of every automatic resize. Named here because
 * the battlemap's sizer reads it and the group deploy that remembers a hand's
 * size writes it.
 */
export const FLAG_FOOTPRINT_LOCK = "footprintLock";

/**
 * Token flag `{width, height}`: the size the module last wrote to the token,
 * stamped in the same write. A stored size that differs from both the
 * prototype's and this stamp is a hand's, which a gather remembers. It blocks
 * nothing; `FLAG_FOOTPRINT_LOCK` alone does.
 */
export const FLAG_SIZE_STAMP = "sizeStamp";

/**
 * Flag key under `flags["acks-extras"]` on an Active Effect that ends when its
 * bearer does something (`ends-on.mjs`): a list of its causes. Named here because the feature that writes the record and the
 * tracker's loss hooks that end it both name it.
 */
export const FLAG_ENDS_ON = "endsOn";

/** Flag key under `flags["acks-extras"]` on an Active Effect a cast left behind. Named here because lib's tracker leaves such a record to its spell. */
export const FLAG_SPELL_EFFECT = "spellEffect";

/**
 * Flag key under `flags["acks-extras"]` on the group that holds a room's occupants: the
 * uuid of the place it holds the bodies of. Named here because the location feature
 * writes and finds it, and a group's Roll refuses a stack of such a group.
 */
export const FLAG_OCCUPANTS_OF = "occupantsOf";

/**
 * The actor sub-types this library adds to the system. Named here, in the
 * one Foundry-free constants file, so a pure-logic module (and the Node test
 * harness that loads it) can import them without pulling in the sheets and
 * models that register them.
 */
export const ANIMAL_TYPE = `${MODULE_ID}.animal`;

/** The actor sub-type of a group, a stack of creatures kept on one actor. */
export const GROUP_TYPE = `${MODULE_ID}.group`;

/** The actor sub-type of a template, the generator that stamps out creatures. */
export const TEMPLATE_TYPE = `${MODULE_ID}.template`;

/** The lang root of the group actor's strings. */
export const GROUP_LANG_PREFIX = `${LANG_PREFIX}.group`;
/** The lang root of a lair's strings. */
export const LAIR_LANG_PREFIX = `${LANG_PREFIX}.lair`;
/** The lang root of the organisation chart's strings. */
export const ORG_LANG_PREFIX = `${LANG_PREFIX}.org`;
/** The flag key naming what a document is a part of (`classes/registry.mjs` `templatePartOf`). */
export const FLAG_TEMPLATE_PART = "templatePart";
/** The flag holding the name an item's owner gave it, shown instead of the one its variations make. */
export const FLAG_DISPLAY_NAME = "displayName";
/** The Item sub-type a variation document is — one way an item differs from its plain self. */
export const VARIATION_TYPE = `${MODULE_ID}.variation`;

/**
 * The token create option that keeps the hit points the token's data carries
 * over the roll the system gives an unlinked monster token as it is created
 * (hp-logic.mjs, `keepsOwnHitPoints`). A caller making a token for a creature
 * it already holds passes it.
 */
export const KEEP_HIT_POINTS_OPTION = `${MODULE_ID}.keepHitPoints`;

/**
 * The operation option an unattended create carries, under the module's own
 * key: `{ [MODULE_ID]: { unattended: true } }`. A create made without a seat
 * watching (an import) passes it, so a create hook that would open a dialog
 * for the new document stays silent. `unattendedOperation` builds it and
 * `isUnattended` reads it back off the options a hook receives.
 */
export const UNATTENDED_OPTION = "unattended";

/**
 * The operation options for a create: the unattended marker when `unattended`, else none.
 *
 * @param {boolean} [unattended]
 * @returns {Record<string, Record<string, boolean>>}
 */
export const unattendedOperation = (unattended) => (unattended ? { [MODULE_ID]: { [UNATTENDED_OPTION]: true } } : {});

/**
 * Do these operation options mark the create as unattended?
 *
 * @param {object | null | undefined} options
 * @returns {boolean}
 */
export function isUnattended(options) {
  const byModule = /** @type {Record<string, Record<string, unknown> | undefined> | null | undefined} */ (options);
  return byModule?.[MODULE_ID]?.[UNATTENDED_OPTION] === true;
}

/** The prefix every custom hook this module fires is named under. */
const NAMESPACE = "acksExtras";

/**
 * Hooks the template generator fires. `RESOLVED` carries `{resolved,
 * template, type, choices, menuPicks}` once a generation's patches, items and flags are
 * merged and before the actor is written, so a feature may add what a
 * generated creature carries — the magic feature draws a repertoire onto a
 * slot block there — by mutating `resolved` in place.
 */
export const TEMPLATE_HOOKS = Object.freeze({
  RESOLVED: `${NAMESPACE}.templateResolved`,
});

/**
 * Fired with `(actor, ids, cause)` after states were taken off an actor because
 * of what it suffered: `ids` are the status ids lost, `cause` what cost them
 * (`damage`, `save` or `moved`). It does not fire when nothing was lost.
 */
export const STATES_LOST_HOOK = `${NAMESPACE}.statesLost`;

/**
 * Fired with `(combat, combatantId, {round})` on the primary GM's client when a
 * combatant's turn begins, in the round `round`: after the tracker has lifted what ends at that turn
 * (`turn-life.mjs` records and the conditions that end with a turn). A round
 * that opened before its initiative was rolled begins no turn until it is
 * rolled.
 */
export const TURN_BEGAN_HOOK = `${NAMESPACE}.turnBegan`;

/**
 * Fired with `(combat, combatantId, {round, path})` on the primary GM's client when
 * the tracker leaves a combatant whose turn began, `path` being its token's
 * movement in that turn and `round` the round that turn ended in: the round advanced or the turn moved forward. The tracker re-sorting after an initiative roll and the Judge
 * stepping back end nothing. Records that end at that turn's end are already
 * lifted when it fires.
 */
export const TURN_ENDED_HOOK = `${NAMESPACE}.turnEnded`;

/**
 * Fired with `(combat, {round})` on the primary GM's client when a fight's round
 * `round` is over: after the last turn's end, before the next round's first turn.
 */
export const ROUND_ENDED_HOOK = `${NAMESPACE}.roundEnded`;

/**
 * Fired with `{summonerUuid, sceneId, tokenIds}` once a summoning's tokens are
 * on the scene, on the client that placed them (the GM's). A feature that
 * moves summons somewhere else, as the party does, listens; lib imports none.
 */
export const SUMMONS_PLACED_HOOK = `${NAMESPACE}.summonsPlaced`;

/**
 * Fired with `{summonerUuid, castIds, tokenUuids, held, refused}` once a
 * dismissal the GM's client carried out has answered, on the client that asked
 * for it: the casts whose creatures it took, the tokens and held summons it
 * named, and how many it refused. A feature that keeps state on a cast's
 * creatures, as a concentration does, listens; lib imports none.
 */
export const SUMMONS_DISMISSED_HOOK = `${NAMESPACE}.summonsDismissed`;

/**
 * The Region behavior sub-type of a live reach: config on a Region attached to
 * its bearer's token that says whose item raised it (`aura-reach.mjs`).
 */
export const AURA_BEHAVIOR_TYPE = `${MODULE_ID}.aura`;

/**
 * Fired with `(token, {cause})` on the primary GM's client once a bearer's
 * reaches were taken down because the bearer is down: `cause` is `hp` (hit
 * points at or below zero) or `defeated` (the defeated status landed). A
 * feature whose item breaks with its bearer keys on it.
 */
export const BEARER_DOWN_HOOK = `${NAMESPACE}.bearerDown`;

/**
 * Flag key under `flags["acks-extras"]` on an item that runs rows (`{activation,
 * rows}`) and on every Active Effect the item runner writes (`{source,
 * activationId, rowKey}`): `item-run.mjs`.
 */
export const FLAG_ITEM_RUN = "itemRun";

/**
 * Flag key under `flags["acks-extras"]` on a chat message that is an item
 * carrier's raised or prompt card (`item-run-card-logic.mjs` `newCard`): the
 * item, row and activation, the bearer, the subjects it lists and the `entries`
 * keyed by moment. Every key is free of dots, so a dotted update reaches one
 * entry. The GM's client reads a relayed press's entry state from it and writes
 * the entry back, so a press is held to what the card holds.
 */
export const FLAG_ITEM_RUN_CARD = "itemRunCard";

/**
 * Flag key under `flags["acks-extras"]` on the whispered save card: the raised
 * card's message id, the entry key and the subject it asks, so a press on it
 * writes the one entry the raised card holds.
 */
export const FLAG_ITEM_RUN_WHISPER = "itemRunWhisper";

/** Flag key under `flags["acks-extras"]` on the Region drawn for a card's area (`card-areas.mjs`): the card's message id. */
export const FLAG_CARD_AREA = "cardArea";

/**
 * Flag key under `flags["acks-extras"]` on a condition record written outside a
 * fight: `{edge: "start"}`. Lib's turn start lifts it when the subject first
 * starts an initiative in a fight, as a record of a fight's clock is lifted
 * (`turn-life.mjs` `markLifts`).
 */
export const FLAG_TURN_MARK = "turnMark";

/**
 * The `rollKey` a morale part carries: a `reaction` part naming it is read on
 * a morale roll and never on a reaction roll, since `recordParts` sends a part
 * that names a roll to `pending` while its caller names none.
 */
export const MORALE_ROLL_KEY = "morale";

/**
 * Flag key under `flags["acks-extras"]` on an Active Effect of a bearer whose
 * item is burning toward a burst: `{source, activationId, spot, clock}`
 * (`item-run-logic.mjs`). Its own key and never `FLAG_TURN_LIFE`: the tracker
 * deletes a turn-life record before the burst could be dealt.
 */
export const FLAG_FUSE = "fuse";

/**
 * Flag key under `flags["acks-extras"]` of an apparent-identity mask: `{true,
 * apparent, secret}`, and on a person's mask (an actor or a placed token) also
 * `kind` and `of` (`actor-disguise.mjs`). An item carries the same key with the
 * same three members (`equipment/disguise-logic.mjs`).
 */
export const FLAG_DISGUISE = "disguise";

/** Item flag key under `flags["acks-extras"]`: `true` on a luck token, spent for one throw again (`character-sheet/fate.mjs`). */
export const FLAG_LUCK = "luckToken";

/** Item flag key under `flags["acks-extras"]` of a consumable's drink figures: `{healDice, saveKind, condition, successHealDice, swigDice, ownKind}`, each figure a reference or a stated value (`swig-logic.mjs` `readDrink`). */
export const FLAG_DRINK = "drink";

/** The status of a creature moving at its running speed (RR p. 293). */
export const STATUS_RUNNING = `${MODULE_ID}.running`;

/** The status of a creature another has fastened onto to drain or dissolve it (MM p. 45); it moves and acts as before. */
export const STATUS_LATCHED = `${MODULE_ID}.latched`;

/** The status of a creature swallowed whole (MM p. 21). */
export const STATUS_SWALLOWED = `${MODULE_ID}.swallowed`;

/** The status of a creature that carries nonlethal damage (RR p. 301); its stacks are how much. */
export const STATUS_NONLETHAL = `${MODULE_ID}.nonlethal`;

/** The status of a creature that carries temporary hit points, the first that damage takes (RR p. 250); its stacks are how many. */
export const STATUS_TEMPORARY = `${MODULE_ID}.temporary`;
