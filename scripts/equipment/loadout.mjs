/* global game */
/**
 * The Loadout model — a derived, per-actor snapshot of what is equipped and
 * whether it is RAW-legal. Normalised from EITHER core `system.equipped` flags
 * OR the paper-doll `slots` flag (Phase 4). Consumed by enforcement, the
 * loadout Active Effect, the roll wrapper, and the public API.
 */
import { MODULE_ID, ITEM_FLAGS, ACTOR_FLAGS, SETTINGS } from "./constants.mjs";
import { STYLE } from "./config.mjs";
import { classifyWeapon, handCost, inferStyle, isHelmet, isShield } from "./profiles.mjs";
import { buildLoadoutChanges, collectStringFlags, sumEffectModifiers, wearerMarkedPieces } from "./effects.mjs";
import { EFFECT_DOMAINS } from "./constants.mjs";
import { weaponProficiency, isWeaponProficient, weaponProficiencyDecided, armorMax, isArmorProficient, enforcementActive } from "./proficiency.mjs";
import { armourLimitedAbilities } from "./armour-limits.mjs";
import { occupiesHand } from "./overlays/shield-variants.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { abilityGrants } from "../lib/proficiency-strip.mjs";
import { bearerLights, lightTypeOf } from "../lib/light.mjs";
import { containedIn, isBodyWeapon } from "../lib/item-model.mjs";
import { netNumericChange } from "../lib/effect-scan.mjs";
import { AC_CHANGE_PHASE } from "./grant-changes.mjs";

/** Violation type keys (for i18n + auto-resolve). */
export const VIOLATION = Object.freeze({
  HAND_OVERFLOW: "handOverflow",
  MULTIPLE_ARMOR: "multipleArmor",
  TOO_MANY_SHIELDS: "tooManyShields",
  SHIELD_NO_STYLE: "shieldNoStyle", // class lacks Weapon & Shield style → no benefit (advisory)
  WEAPON_NOT_PROFICIENT: "weaponNotProficient", // weapon unusable by class (advisory; triggers nonProficientUse)
  ARMOR_NOT_PROFICIENT: "armorNotProficient", // worn armour above class proficiency (advisory; triggers nonProficientUse)
  STYLE_NOT_PROFICIENT: "styleNotProficient", // using an untrained fighting style (advisory; triggers nonProficientUse)
  NON_PROFICIENT_USE: "nonProficientUse", // the full non-proficient use package (RR p. 15): attacks as a 0th-level fighter, no attribute bonus to attack/AC, no class powers, no XP
  ABILITY_ARMOUR_LIMITED: "abilityArmourLimited", // abilities whose imported armour limit the loadout breaks (advisory)
  ABILITY_ARMOUR_UNDECIDED: "abilityArmourUndecided", // abilities carrying an armour limit with no imported rung to judge by (advisory)
});

/** The player's chosen grip for a weapon: "auto" (default), "1h", or "2h". */
export function weaponGrip(item) {
  const g = item?.getFlag?.(MODULE_ID, ITEM_FLAGS.GRIP);
  return g === "1h" || g === "2h" ? g : "auto";
}

/** Cycle a weapon's grip: auto → 1h → 2h → auto. Returns the new grip. */
export async function cycleGrip(item) {
  const next = { "auto": "1h", "1h": "2h", "2h": "auto" }[weaponGrip(item)];
  if (next === "auto") await item.unsetFlag?.(MODULE_ID, ITEM_FLAGS.GRIP);
  else await item.setFlag?.(MODULE_ID, ITEM_FLAGS.GRIP, next);
  return next;
}

/**
 * Hands held full by something other than a drawn weapon or a shield in hand:
 * the light sources this actor bears that are burning (lib's `bearerLights`,
 * which reads the party sheet's record for a member and the actor's own flag
 * for anyone else), and the mapper's kit when the party sheet has them
 * drawing the map (the formation feature; zero when nothing tracks the
 * actor). `kit` is the kit the sheet can list: the quill and parchment the
 * mapper carries, in the order they take the hands, less any piece stowed in
 * a container.
 * @returns {{lights: object[], mapping: number, kit: Item[]}}
 */
export function formationHands(actor) {
  const lights = bearerLights(actor).filter((l) => l?.lit || l?.shielded);
  const busy = globalThis.acksExtras?.formation?.handsOccupied?.(actor?.id);
  const mapping = Number.isFinite(busy?.mapping) ? busy.mapping : 0;
  const ids = mapping > 0 ? globalThis.acksExtras?.formation?.kitInHand?.(actor?.id) ?? [] : [];
  const kit = ids.map((id) => actor?.items?.get?.(id)).filter((i) => i && !containedIn(i));
  return { lights, mapping, kit };
}

/** Hands occupied by lit light sources this actor bears that no drawn light accounts for. */
export function heldLightHands(actor) {
  return getLoadout(actor).heldLights;
}

/**
 * Whether a light of `type` can be struck without a further hand: a source of
 * that type already drawn and not yet burning is lit where it is, and
 * otherwise one spare hand holds the new flame. Lib's `prepareToLight` asks
 * this through the API before it asks for a spare hand.
 */
export function roomForLight(actor, type) {
  return Boolean(unlitInHand(actor, type)) || getLoadout(actor).handsSpare > 0;
}

/**
 * The drawn source of `type` not yet burning, or null: the item a flame of
 * that type is struck on. A light lit on it needs no hand freed and no fuel
 * off a stack — the source in hand is the gear, and burns on its own timer.
 */
export function unlitInHand(actor, type) {
  return getLoadout(actor).lightsInHand.find((l) => l.type === type && !l.lit)?.item ?? null;
}

/**
 * Name the hands that hold nothing this sheet lists — a light burning in no
 * drawn source, the mapper's kit the sheet cannot show — as a short display
 * clause, or "" when every occupied hand is accounted for by a listed row.
 *
 * A hand count the visible gear cannot explain reads as a miscount, and the
 * player's only remedy is to unequip things that were never the problem. Every
 * surface quoting a hand total states this alongside it. A readied torch in
 * hand explains the light burning in it, and the quill and parchment listed at
 * the hands explain the mapping hands, so neither is named here.
 *
 * @param {{heldLights?: number, mappingUnlisted?: number}} source a Loadout,
 *   or a hand-overflow violation's `detail` — both carry the two counts.
 */
export function heldHandsClause(source) {
  const say = (key, n) => {
    const full = `ACKS-EQUIPMENT.wear.${key}`;
    return game.i18n?.has?.(full) ? game.i18n.format(full, { n }) : `${n} ${key}`;
  };
  const parts = [];
  if (source?.heldLights > 0) parts.push(say("handsLights", source.heldLights));
  if (source?.mappingUnlisted > 0) parts.push(say("handsMapping", source.mappingUnlisted));
  return parts.join(", ");
}

/**
 * The order in which held gear gives up a hand: shields first, then weapons
 * newest-first. Shields lead because a shield's only cost IS the hand — putting
 * one on the back loses an AC point, while sheathing a weapon disarms.
 *
 * Deliberately NOT the hand-overflow violation's candidate list, which names
 * every equipped shield including a strapped one. That list answers "what is
 * implicated in this overflow"; this one answers "what can actually free a
 * hand", and a strapped shield occupies none.
 */
export function releaseOrder(loadout) {
  return [...loadout.handShields, ...loadout.weapons.slice().reverse().map((w) => w.item)];
}

/** Base hand budget for an actor (2 + Four-Arms/anatomy effects + setting). */
export function handBudget(actor) {
  const base = Number(game.settings.get(MODULE_ID, SETTINGS.DEFAULT_HAND_BUDGET)) || 2;
  return base + sumEffectModifiers(actor, EFFECT_DOMAINS.HAND_BUDGET);
}

/**
 * Fold a style token to its comparison key: lowercase, letters only. Canonical
 * keys are already letters-only, so this is a no-op for them and only bites
 * hand-written values — a `styles` flag typed with capitals and an ampersand has to land on
 * the same key `STYLE.WEAPON_SHIELD` folds to, or the Training pill lights while
 * the enforcement gate stays shut. Every style comparison here folds both sides;
 * the Training strip folds identically, and the two must not drift apart.
 */
const styleKey = (s) => String(s ?? "").toLowerCase().replaceAll(/[^a-z]/g, "");

/** Fighting styles the actor is TRAINED in (RAW: single + missile mandatory). */
export function trainedStyles(actor) {
  const set = new Set(["single", "missile"]);
  const flag = actor.getFlag?.(MODULE_ID, ACTOR_FLAGS.STYLES);
  if (typeof flag === "string") flag.split(",").map(styleKey).filter(Boolean).forEach((s) => set.add(s));
  else if (Array.isArray(flag)) flag.forEach((s) => set.add(styleKey(s)));
  for (const s of collectStringFlags(actor, EFFECT_DOMAINS.STYLE_PROFICIENT)) {
    const [style, kind] = s.split(":", 2);
    if (!kind) set.add(styleKey(style)); // base training marker
  }
  // A fighting style an imported proficiency item states trains it the way a
  // marker does: the same reading lights its Training pill.
  for (const s of abilityGrants(actor).styles) set.add(styleKey(s));
  return set;
}

/**
 * Does the actor carry any training record: a weapon grant, an armour grant or
 * a fighting style, on its profile flags or as an effect's training marker? A
 * character with none (a hand-entered one, or one whose class states no
 * training) is unrestricted in its styles as it is in its weapons and armour,
 * so no style it wields reads as untrained. An imported proficiency item widens
 * a record and never makes one, as with weapons and armour. A recorded
 * restriction, a class's training that names no style included, is enforced.
 */
export function trainingDeclared(actor) {
  if (weaponProficiency(actor).tokens.size) return true;
  if (collectStringFlags(actor, EFFECT_DOMAINS.ARMOR_PROF).size || actor.getFlag?.(MODULE_ID, ACTOR_FLAGS.ARMOR_MAX)) return true;
  const flag = actor.getFlag?.(MODULE_ID, ACTOR_FLAGS.STYLES);
  if ((Array.isArray(flag) ? flag : String(flag ?? "").split(",")).some((s) => styleKey(s))) return true;
  return collectStringFlags(actor, EFFECT_DOMAINS.STYLE_PROFICIENT).size > 0;
}

/** Fighting styles the actor is SPECIALIZED in (Fighting Style Specialization). */
export function specializedStyles(actor) {
  const set = new Set();
  for (const s of collectStringFlags(actor, EFFECT_DOMAINS.STYLE_PROFICIENT)) {
    const [style, kind] = s.split(":", 2);
    if (kind === "spec") set.add(style);
  }
  return set;
}

/**
 * The loadout the actor would hold with every equipped shield taken off, or
 * `loadout` itself where none is equipped.
 * @param {Actor.Stored} actor
 * @param {Loadout} [loadout]
 * @returns {Loadout}
 */
export function loadoutWithoutShields(actor, loadout = getLoadout(actor)) {
  return loadoutWithout(actor, loadout, shieldsOf(loadout));
}

/** @typedef {{id: string}} Piece An equipped item, as the armour class readings name it. */

/**
 * The equipped shields of a loadout.
 * @param {Loadout} loadout
 * @returns {Piece[]}
 */
function shieldsOf(loadout) {
  return /** @type {Piece[]} */ (loadout.shields);
}

/**
 * The loadout the actor would hold with `pieces` taken off, or `loadout` itself where there are none.
 * @param {Actor.Stored} actor
 * @param {Loadout} loadout
 * @param {Piece[]} pieces
 * @returns {Loadout}
 */
function loadoutWithout(actor, loadout, pieces) {
  return pieces.length ? getLoadout(actor, { overrides: new Map(pieces.map((p) => [p.id, false])) }) : loadout;
}

/**
 * The loadout the actor would hold with every suit, helmet and shield taken off,
 * or `loadout` itself where none is equipped.
 * @param {Actor.Stored} actor
 * @param {Loadout} [loadout]
 * @returns {Loadout}
 */
export function loadoutWithoutArmour(actor, loadout = getLoadout(actor)) {
  return loadoutWithout(actor, loadout, wornArmour(loadout));
}

/**
 * Every equipped piece of armour in the loadout: suits, helmets and shields.
 * @param {Loadout} loadout
 * @returns {Piece[]}
 */
function wornArmour(loadout) {
  const suits = /** @type {Piece[]} */ ([...loadout.extraArmor, ...(loadout.armor ? [loadout.armor] : []), ...loadout.helmets]);
  return [...suits, ...shieldsOf(loadout)];
}

/**
 * The armour class figures as core prepared them.
 * @param {Actor.Stored} actor
 * @returns {{mod: number, value: number, naked: number}}
 */
function acFigures(actor) {
  const ac = /** @type {{ac?: {mod?: unknown, value?: unknown, naked?: unknown}}} */ (actor.system).ac;
  return { mod: Number(ac?.mod) || 0, value: Number(ac?.value) || 0, naked: Number(ac?.naked) || 0 };
}

/**
 * The net shift the pieces' own effects make to `key` in `phase` (`owned`) and
 * every other change makes (`rest`), replayed from the value before the phase.
 * @param {Actor.Stored} actor
 * @param {string} key
 * @param {number} now the field's prepared value
 * @param {string} phase
 * @param {Piece[]} pieces
 * @returns {{owned: number, rest: number}}
 */
function pieceChanges(actor, key, now, phase, pieces) {
  const ids = new Set(pieces.map((p) => p.id));
  /** @type {(effect: {parent?: {documentName?: string, id?: string} | null}, change: {phase?: unknown}) => boolean} */
  const inPhase = (effect, change) => (change.phase ?? "initial") === phase;
  const base = now - netNumericChange(actor, key, now, { admit: inPhase });
  const all = netNumericChange(actor, key, base, { admit: inPhase });
  const rest = netNumericChange(actor, key, base, {
    admit: (effect, change) => {
      const parent = /** @type {{documentName?: string, id?: string} | null | undefined} */ (effect.parent);
      return inPhase(effect, change) && !(parent?.documentName === "Item" && ids.has(String(parent.id)));
    },
  });
  return { owned: all - rest, rest };
}

/**
 * The armour class the pieces' own effects write: a bonus a worn item carries on
 * the stored bonus (initial phase) or on the total (the final phase).
 * @param {Actor.Stored} actor
 * @param {Piece[]} pieces
 * @returns {{mod: number, value: number, restValue: number}}
 */
function pieceAC(actor, pieces) {
  const ac = acFigures(actor);
  const mod = pieceChanges(actor, "system.ac.mod", ac.mod, "initial", pieces);
  const value = pieceChanges(actor, "system.ac.value", ac.value, AC_CHANGE_PHASE, pieces);
  return { mod: mod.owned, value: value.owned, restValue: value.rest };
}

/** What the loadout effect built for `loadout` adds to `system.ac.mod`. */
function loadoutAC(actor, loadout) {
  let n = 0;
  for (const c of buildLoadoutChanges(actor, loadout)) {
    if (c.key !== "system.ac.mod") continue;
    const v = Number(c.value);
    if (!Number.isFinite(v)) continue;
    if (c.type === "add") n += v;
    else if (c.type === "subtract") n -= v;
  }
  return n;
}

/**
 * The shield's share of the character's prepared `system.ac.value`: what
 * taking every equipped shield off would remove. That is core's
 * `system.ac.shield` and every change the loadout effect writes because the
 * shield is there: a strap or an untrained style cancelling its AC, the
 * non-proficient package an untrained Weapon & Shield style brings, a bonus
 * gated on carrying one. The figure is the difference between the loadout
 * effect's AC changes now and those of the loadout without the shields, so it
 * can be negative (a shield that costs more than it gives) or exceed the
 * shield's own AC. A bonus a worn shield's own effects write (a magic shield's
 * change to the total) is part of it. Subtracting it from the value gives the
 * armour reading.
 * @param {Actor.Stored} actor
 * @param {Loadout} [loadout]
 * @returns {number}
 */
export function shieldACInForce(actor, loadout = getLoadout(actor)) {
  const shield = Number(actor.system?.ac?.shield) || 0;
  const without = loadoutWithoutShields(actor, loadout);
  const own = pieceAC(actor, shieldsOf(loadout));
  const share = without === loadout ? shield : shield + loadoutAC(actor, loadout) - loadoutAC(actor, without);
  return share + own.mod + own.value;
}

/**
 * The armour class readings of a loadout in one read: the shield's share, the
 * unarmoured figure, and the loadouts without the shields and without any
 * armour (null where nothing is equipped to take off), and the ids of the
 * shields whose own effects the shield's share takes off.
 * @param {Actor.Stored} actor
 * @param {Loadout} [loadout]
 * @returns {{shield: number, shieldIds: string[], unarmoured: number, shieldless: Loadout | null, bare: Loadout | null}}
 */
export function acReadings(actor, loadout = getLoadout(actor)) {
  const shieldless = loadoutWithoutShields(actor, loadout);
  const bare = loadoutWithoutArmour(actor, loadout);
  return {
    shield: shieldACInForce(actor, loadout),
    shieldIds: shieldsOf(loadout).map((piece) => piece.id),
    unarmoured: unarmouredACInForce(actor, loadout),
    shieldless: shieldless === loadout ? null : shieldless,
    bare: bare === loadout ? null : bare,
  };
}

/**
 * The armour class with every suit, helmet and shield taken off: Dexterity,
 * the stored bonus and every part that holds with nothing worn. A creature
 * answers `ac.naked` as it stands.
 * @param {Actor.Stored} actor
 * @param {Loadout} [loadout]
 * @returns {number}
 */
export function unarmouredACInForce(actor, loadout = getLoadout(actor)) {
  const ac = acFigures(actor);
  if (actor.type !== "character") return ac.naked;
  const bare = loadoutWithoutArmour(actor, loadout);
  const own = pieceAC(actor, wornArmour(loadout));
  return ac.naked + ac.mod - own.mod - loadoutAC(actor, loadout) + loadoutAC(actor, bare) + own.restValue;
}

/**
 * Compute the full loadout for an actor from its equipped items.
 * @param {Actor.Stored} actor
 * @param {object} [opts]
 * @param {Map<string, boolean>} [opts.overrides] itemId → equipped, letting a
 *   caller resolve the loadout a pending equip/unequip *would* produce before
 *   committing it. Enforcement uses this to judge a toggle before it lands.
 * @returns {Loadout}
 */
export function getLoadout(actor, opts = {}) {
  const budget = handBudget(actor);
  const isEq = (i) => (opts.overrides?.has(i.id) ? opts.overrides.get(i.id) : Boolean(i.system?.equipped));
  // A creature's own attacks are its body, never a weapon in its hands.
  const equippedWeapons = actor.items.filter((i) => i.type === ITEM_TYPE.weapon && isEq(i) && !isBodyWeapon(actor, i));
  const equippedArmor = actor.items.filter((i) => i.type === ITEM_TYPE.armor && isEq(i));

  const shields = equippedArmor.filter(isShield);
  const helmets = equippedArmor.filter((a) => !isShield(a) && isHelmet(a));
  const suits = equippedArmor.filter((a) => !isShield(a) && !isHelmet(a));

  // Classify weapons and assign hand costs (minimum, i.e. medium counts as 1).
  const wprof = weaponProficiency(actor);
  const weapons = equippedWeapons.map((item) => {
    const profile = classifyWeapon(item);
    const wornHand = item.getFlag?.(MODULE_ID, ITEM_FLAGS.WORN_HAND) ?? null;
    return {
      item,
      profile,
      wornHand,
      handsMin: handCost(profile, { twoHanded: false }),
      wieldTwoHanded: false,
      // Versatile: the GRIP changes the cost — one hand held, two in a two-
      // handed grip (a medium melee weapon). Only these offer a grip CHOICE; a
      // weapon that costs two hands however it is held has none.
      canTwoHand: profile.melee && handCost(profile, { twoHanded: false }) === 1 && handCost(profile, { twoHanded: true }) === 2,
      grip: weaponGrip(item), // "auto" | "1h" | "2h"
      gripBlocked: false, // wants 2H but the hands are not free
      thrownAway: Boolean(item.getFlag?.(MODULE_ID, ITEM_FLAGS.THROWN_STATE)),
      melee: profile.melee,
      missile: profile.missile,
      proficient: isWeaponProficient(actor, profile, wprof),
      // False where the grants cannot say: a figure they ask of this weapon is
      // not imported, so `proficient` is an absence of refusal, not a verdict.
      proficiencyDecided: weaponProficiencyDecided(actor, profile, wprof),
    };
  });

  // Only a shield carried IN HAND costs a hand; a strapped one (JJ variant
  // overlay) rides the back or front and leaves both hands free.
  const handShields = shields.filter(occupiesHand);
  // A burning light is held, and a mapper works with a quill in one hand and
  // parchment in the other. A light record is the party sheet's (or the lone
  // actor's flag), a drawn light source is a weapon above: a readied torch
  // that is lit is ONE hand, so each drawn light source absorbs one burning
  // record of its type, and only the records left over cost a hand of their
  // own. The kit counts whether or not the sheet can list it.
  const { lights: burning, mapping: mappingHands, kit: mappingKit } = formationHands(actor);
  const unabsorbed = burning.slice();
  const lightsInHand = equippedWeapons
    .filter((i) => i.getFlag?.(MODULE_ID, "light") === true)
    .map((item) => {
      const type = lightTypeOf(item);
      const at = unabsorbed.findIndex((l) => l.type === type);
      const record = at !== -1 ? unabsorbed.splice(at, 1)[0] : null;
      return { item, type, lit: Boolean(record), light: record };
    });
  const heldLights = unabsorbed.length;
  let handsUsed = weapons.reduce((n, w) => n + w.handsMin, 0) + handShields.length + heldLights + mappingHands;
  // What is COMMITTED — every hand that something would have to be put down to
  // free. Captured before the two-handed grip below, which is elective: a
  // versatile weapon takes the spare hand for the better damage die and gives it
  // straight back the moment a torch or a map wants it. Anything asking "is
  // there room for one more thing?" must read this, not handsFree, or a
  // swordsman with a free hand reads as having none.
  const handsCommitted = handsUsed;

  const trained = trainedStyles(actor);
  // Styles are held to the record only while enforcement is on and the actor
  // has a training record to hold them to (`trainingDeclared`).
  const stylesHeld = enforcementActive() && trainingDeclared(actor);
  // The default grip is the character's best option under the rules: "auto"
  // widens to two hands for the better die when the two-handed style is
  // trained or styles are not held, and stays in one hand otherwise, where
  // the wider grip would buy the whole non-proficient package for holding a
  // single sword. An explicit "2h" is the player's call and is honoured. A
  // creature has no grip control and holds a weapon in one hand.
  const autoTwoHands = actor.type === ACTOR_TYPE.character && (!stylesHeld || trained.has(styleKey(STYLE.TWO_HANDED)));

  // HELD IN BOTH HANDS is a fact of the weapon before it is a choice of grip.
  // A bow, a crossbow, a great sword, a staff-sling: the minimum cost is two,
  // so both hands are on it whatever else is carried — a shield, a second
  // weapon or a torch beside it surfaces as a hand overflow below, never as a
  // one-handed bow. Marked for every such weapon, not only a lone melee one:
  // a drawn bow left in the main hand shows an empty off hand, an invitation
  // the hand count then refuses.
  for (const w of weapons) if (w.handsMin >= 2) w.wieldTwoHanded = true;

  // GRIP resolution. A two-handed grip needs BOTH hands, so only a lone melee
  // weapon with no in-hand shield can take it. The player's grip
  // choice governs: "1h" forces one hand; "2h" is honoured only when the hands
  // are actually free (else it is BLOCKED and surfaced); "auto" takes the two-
  // handed grip when hands are free and the style is trained, one-handed
  // otherwise.
  const loneMelee = weapons.length === 1 && !handShields.length && weapons[0].melee;
  if (loneMelee) {
    const w = weapons[0];
    if (w.canTwoHand) {
      // Versatile: the two-handed grip costs ONE hand beyond the one-handed
      // hold, so it needs a spare hand NOW — after weapons, shields, AND any
      // held light are counted. This is what makes a held torch block 2H.
      const twoHandDelta = 2 - w.handsMin; // 1 for a medium weapon
      const spare = budget - handsUsed;
      if (w.grip === "1h") {
        w.wieldTwoHanded = false;
      } else if ((w.grip === "2h" || (w.grip === "auto" && autoTwoHands)) && spare >= twoHandDelta) { w.wieldTwoHanded = true; handsUsed += twoHandDelta; }
    }
  }

  // The "check against free hands": any versatile weapon whose player asked for
  // a two-handed grip but did NOT get it — a shield or second weapon occupies
  // the off hand, or it is not the lone weapon — is BLOCKED, surfaced so the UI
  // can show why (rather than silently ignoring the request).
  for (const w of weapons) {
    if (w.canTwoHand && w.grip === "2h" && !w.wieldTwoHanded) w.gripBlocked = true;
  }

  const hasShield = handShields.length > 0; // only a shield in hand forms Weapon & Shield
  const overrideStyle = actor.getFlag?.(MODULE_ID, ACTOR_FLAGS.ACTIVE_STYLE) ?? null;
  const activeStyle = overrideStyle ?? inferStyle(weapons, hasShield);

  const spec = specializedStyles(actor);
  // RR ch.3 (Fighting Styles): without the Weapon & Shield style a character
  // gains no benefit from a shield. False only while styles are held and a
  // shield is in hand without the style — the loadout effect then cancels the
  // shield's AC, and the advisory below says so.
  const shieldStyled = !hasShield || !stylesHeld || canUseShieldStyle(actor, trained);
  // Style training reads the same module-owned flags as weapon/armour
  // proficiency, so it falls under the same kill switch: with the abilities
  // feature active those flags are absent on a correctly built character and every
  // style would read as untrained, triggering Non-Proficient Use.
  const styleProficient = !stylesHeld || trained.has(styleKey(activeStyle));

  // --- Violations -------------------------------------------------------
  const violations = [];
  if (handsUsed > budget) {
    // Auto-resolve candidates: shields first, then off-hand/extra weapons.
    const candidates = [
      ...shields.map((s) => ({ item: s, kind: "shield" })),
      ...weapons.slice().reverse().map((w) => ({ item: w.item, kind: "weapon" })),
    ];
    violations.push({
      type: VIOLATION.HAND_OVERFLOW,
      items: candidates.map((c) => c.item),
      // The unlisted hands travel with the violation. They are the only
      // occupied hands holding nothing this sheet lists, so a message built
      // from `items` alone can never account for the count it quotes.
      detail: { handsUsed, budget, heldLights, mappingHands, mappingUnlisted: mappingHands - mappingKit.length },
    });
  }
  // `items` is what the resolve takes off: all but the last-equipped. `named`
  // is every one worn, which the message lists, since the system sums the AC
  // of each equipped armour and shield while they stand.
  if (suits.length > 1) {
    violations.push({ type: VIOLATION.MULTIPLE_ARMOR, items: suits.slice(0, -1), named: suits });
  }
  // One shield at a time (RR p141), however it is carried: an in-hand shield
  // and a back-strapped one are two, so every equipped shield is counted.
  if (shields.length > 1) {
    violations.push({ type: VIOLATION.TOO_MANY_SHIELDS, items: shields.slice(0, -1), named: shields });
  }
  if (!shieldStyled) {
    violations.push({ type: VIOLATION.SHIELD_NO_STYLE, items: shields, advisory: true });
  }

  // --- Proficiency advisories (never blocking; roll penalties land in Phase 3) ---
  const armor = suits.at(-1) ?? null;
  const amax = armorMax(actor);
  const armorProficient = armor ? isArmorProficient(actor, armor, amax) : true;
  const nonProfWeapons = weapons.filter((w) => !w.proficient);
  if (nonProfWeapons.length) {
    violations.push({ type: VIOLATION.WEAPON_NOT_PROFICIENT, items: nonProfWeapons.map((w) => w.item), advisory: true });
  }
  if (armor && !armorProficient) {
    violations.push({ type: VIOLATION.ARMOR_NOT_PROFICIENT, items: [armor], advisory: true, detail: { max: amax } });
  }
  if (weapons.length && !styleProficient) {
    violations.push({ type: VIOLATION.STYLE_NOT_PROFICIENT, items: weapons.map((w) => w.item), advisory: true, detail: { style: activeStyle } });
  }
  // Non-proficient use (RR p. 15): the condition is the equipped STATE — any
  // unusable weapon, unusable worn armour, or an untrained fighting style
  // (weapon and style proficiency are distinct; BOTH are required). Attack/AC
  // land in roll-wrap + the loadout effect; class powers and XP are
  // Judge-side, surfaced via the violation. A worn piece whose effect marks
  // the wearer's kind (`wearerMarkedPieces`) also stands here: it is the suit's
  // doing and not class training, so no kill switch of the training reaches it.
  const wearerPieces = wearerMarkedPieces(actor);
  const wearerMarked = wearerPieces.length > 0;
  const nonProficientUse
    = wearerMarked || Boolean(nonProfWeapons.length > 0 || (armor && !armorProficient) || (weapons.length > 0 && !styleProficient));
  if (nonProficientUse) {
    // Offending items; when the only failure is an untrained STYLE the weapons
    // being used in that style are the offenders.
    const offenders = [...new Set([...nonProfWeapons.map((w) => w.item), ...(armor && !armorProficient ? [armor] : []), ...wearerPieces.filter(Boolean)])];
    violations.push({
      type: VIOLATION.NON_PROFICIENT_USE,
      items: offenders.length ? offenders : weapons.map((w) => w.item),
      advisory: true,
      detail: { style: activeStyle },
    });
  }

  // Armour limits an ability carries (`armour-limits.mjs`): any equipped shield
  // counts, in hand or strapped.
  const armourLimits = armourLimitedAbilities(actor, { armor, shield: shields[0] ?? null });
  if (armourLimits.blocked.length) {
    violations.push({
      type: VIOLATION.ABILITY_ARMOUR_LIMITED,
      items: [armor, shields[0]].filter(Boolean),
      advisory: true,
      detail: { abilities: armourLimits.blocked.join(", ") },
    });
  }
  if (armourLimits.undecided.length) {
    violations.push({
      type: VIOLATION.ABILITY_ARMOUR_UNDECIDED,
      items: [],
      advisory: true,
      detail: { abilities: armourLimits.undecided.join(", ") },
    });
  }

  return {
    actorId: actor.id,
    handBudget: budget,
    handsUsed,
    handsFree: Math.max(0, budget - handsUsed),
    handsCommitted,
    handsSpare: Math.max(0, budget - handsCommitted),
    heldLights, // hands occupied by burning lights no drawn source accounts for
    lightsInHand, // the drawn light sources, each with the burning record it absorbed
    mappingHands, // hands occupied by the mapper's kit (formation)
    mappingKit, // the kit items listed at the hands, main hand first
    mappingUnlisted: mappingHands - mappingKit.length, // kit hands no listed row explains
    weapons,
    armor,
    armorProficient,
    armorMax: amax,
    extraArmor: suits.slice(0, -1),
    shields,
    handShields,
    shield: handShields[0] ?? shields[0] ?? null,
    helmet: helmets[0] ?? null,
    helmets,
    hasHelmet: helmets.length > 0,
    activeStyle,
    trainedStyles: trained,
    specStyles: spec,
    styleProficient,
    shieldStyled,
    nonProficientUse,
    wearerMarked,
    armourLimits,
    violations,
    legal: violations.every((v) => v.advisory),
  };
}

/** Does the actor have the Weapon & Shield style (so shields grant AC)? */
function canUseShieldStyle(actor, trained = trainedStyles(actor)) {
  return trained.has(styleKey(STYLE.WEAPON_SHIELD));
}

/**
 * @typedef {object} Loadout
 * @property {number} handBudget
 * @property {number} handsUsed
 * @property {number} handsFree hands not in use right now
 * @property {number} handsCommitted hands something would have to be put down to free
 * @property {number} handsSpare room for one more thing (elective grips yield)
 * @property {number} heldLights burning lights held in no drawn source
 * @property {{item: Item, type: string, lit: boolean, light: object|null}[]} lightsInHand drawn light sources and the burning record each absorbed
 * @property {number} mappingHands hands the mapper's kit takes
 * @property {Item[]} mappingKit the kit listed at the hands, main hand first
 * @property {number} mappingUnlisted kit hands no listed row explains
 * @property {object[]} weapons
 * @property {object|null} armor
 * @property {object[]} extraArmor every equipped suit but the last
 * @property {object[]} shields
 * @property {object|null} shield
 * @property {object|null} helmet
 * @property {object[]} helmets every equipped helmet
 * @property {string} activeStyle
 * @property {Set<string>} trainedStyles
 * @property {Set<string>} specStyles
 * @property {boolean} styleProficient
 * @property {boolean} shieldStyled the in-hand shield is backed by the style, so its AC counts
 * @property {boolean} nonProficientUse the full non-proficient package applies
 * @property {boolean} wearerMarked a worn piece's effect marks the wearer's kind as non-proficient in it (`wearerMarkedPieces`); the attack throw takes both terms of the package
 * @property {{blocked: string[], undecided: string[]}} armourLimits the actor's abilities whose armour limit the loadout breaks, and those it cannot be judged for
 * @property {{type,items,named?,advisory?,detail?}[]} violations `named`, where present, is what the message lists in place of `items`
 * @property {boolean} legal
 */
