/* global game */
/**
 * The per-weapon modifiers the equipment feature adds to the system's attack
 * throw, as the labelled rows the attack seam carries
 * (`lib/patches/attack-throw.mjs`), and the grip it offers as a damage mode.
 *
 * Always-on, loadout-level modifiers (fighting-style specialization, Combat
 * Reflexes, Swashbuckling) are folded into the system's own `system.*.mod`
 * fields by the managed loadout Active Effect. What cannot be a static actor
 * modifier is per weapon and per kind of attack, and is answered here:
 *
 *   - non-proficient use (RR 15): a character equipped with any weapon or
 *     armour unusable by their class, or an untrained fighting style, attacks
 *     with the untrained throw, and no attribute BONUS reaches the throw;
 *   - Weapon Finesse: DEX in place of STR on a tiny, small or medium melee
 *     weapon, when DEX is the better of the two;
 *   - a damage-attribute substitution (Strength of Faith): another score in
 *     place of STR on every damage roll STR modifies;
 *   - a weapon that takes no damage bonus (a torch): the body's bonuses are
 *     left off its die, its penalties stay;
 *   - a special manoeuvre declared with the attack: its attack penalty, on a
 *     character or a monster, and the dice a rider ability adds to the
 *     damage of a manoeuvre it names (`maneuverRider`);
 *   - a bonus an effect writes for natural attacks or for thrown attacks alone
 *     (`attackNatural`, `damageNatural`, `attackThrown`, `damageThrown`): one
 *     labelled row per effect, on any actor that has the effect, a monster
 *     included (`scopedRows`);
 *   - the extraordinary mark of a natural or a thrown attack, a question of
 *     the seam rather than a row (`dealsExtraordinaryDamage`).
 *
 * An effect that carries a condition is an election: its rows and marks join
 * an attack only when the attack's context holds the effect's id
 * (`ctx.elected`, asked by `attack-election.mjs`; `electableEffects` lists
 * what an attack can be offered).
 *
 * The system adds STR to the damage of a melee and of a thrown attack itself,
 * so a hurled axe needs nothing from here. The two-handed die of a medium
 * weapon is the system's ALTERNATE damage mode: offered where the weapon
 * table prints one, and put first when the loadout already holds the weapon
 * in both hands, since the system opens on the first mode listed.
 *
 * Pure: every function reads documents and returns data, so a suite asserts
 * them without Foundry (`tools/test-held-grip.mjs`,
 * `tools/test-weapon-damage-blank.mjs`).
 */
import { LANG, EFFECT_DOMAINS, ACTOR_FLAGS } from "./constants.mjs";
import { SIZE } from "./config.mjs";
import { getLoadout } from "./loadout.mjs";
import { classifyWeapon, canOneHand } from "./profiles.mjs";
import { damageFormulaOf } from "./properties.mjs";
import { isWeaponProficient } from "./proficiency.mjs";
import { hasEffectFlag, stringFlagValue, collectEffectModifiers, conditionalEffects } from "./effects.mjs";
import { maneuverMods, MANEUVERS, overlayEnabled as maneuverOverlayEnabled } from "./overlays/maneuvers.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { ITEM_TYPE, ACTOR_TYPE } from "../lib/vocab.mjs";
import { isNaturalAttack } from "../lib/item-model.mjs";
import { extraordinaryOf } from "../lib/damage-type.mjs";
import { numOrNull } from "../lib/util.mjs";
import { hasDoc, getDoc, citeOf } from "../lib/tables.mjs";
import { consumedRows } from "../lib/typed-modifiers.mjs";
import { MODULE_ID } from "../lib/constants.mjs";

/**
 * The `equipment` document's tables for two figures a single sentence prints:
 * the sizes Weapon Finesse takes (RR 121) and the unarmed strike's die (RR 299).
 */
export const PRINTED_FIGURE_TABLES = Object.freeze({ finesse: "weaponFinesse", unarmed: "unarmedStrike" });

/** One table of the `equipment` document as the registry holds it now, or `{}`. */
function equipmentTable(table) {
  const t = hasDoc(RULEDATA_DOC) ? getDoc(RULEDATA_DOC)?.tables?.[table] : null;
  return t && typeof t === "object" ? t : {};
}

/**
 * Whether Weapon Finesse takes a weapon of this size: true when the imported
 * list names it, false when the list is imported, the size is known and the list
 * does not name it, and null when either the list or the size is not stated.
 * Only false refuses. A Judge's override may hold anything, so a list that is
 * not an array of words counts as not imported.
 * @param {string|null|undefined} size a `SIZE` value
 * @returns {boolean|null}
 */
export function finesseTakes(size) {
  const list = equipmentTable(PRINTED_FIGURE_TABLES.finesse).sizes;
  const sizes = Array.isArray(list) ? list.filter((s) => typeof s === "string" && s) : [];
  if (!sizes.length || !size) return null;
  return sizes.includes(size);
}

/** Whether the list of sizes Weapon Finesse takes is imported (`finesseTakes` can decide at all). */
export const finesseSizesImported = () => finesseTakes(SIZE.MEDIUM) !== null;

/**
 * `text` as the unarmed strike's die, or null: a die is `NdM` and nothing else.
 * The one test for what the table may hold, so what the damage prompt keeps is
 * what `unarmedStrikeDie` reads back.
 * @param {unknown} text
 * @returns {string|null}
 */
export function asUnarmedDie(text) {
  return typeof text === "string" && /^\d*d\d+$/i.test(text.trim()) ? text.trim() : null;
}

/**
 * The unarmed strike's damage die as the Judge's import holds it, or null when
 * it is not imported. A die is `NdM`; anything else counts as not imported.
 * @returns {string|null}
 */
export function unarmedStrikeDie() {
  return asUnarmedDie(equipmentTable(PRINTED_FIGURE_TABLES.unarmed).damage);
}

/** The die this character's owner kept on it from the strike's prompt, or null. */
export const characterUnarmedDie = (actor) => asUnarmedDie(actor?.getFlag?.(MODULE_ID, ACTOR_FLAGS.UNARMED_DIE));

/**
 * The die this character's Unarmed Strike rolls: its own, else the world's
 * (a Judge's override, then the import), else null and the strike asks.
 * @returns {string|null}
 */
export const unarmedDieOf = (actor) => characterUnarmedDie(actor) ?? unarmedStrikeDie();

/**
 * Which layer answers `unarmedDieOf`: `"character"`, `"override"` (the world's
 * die is a Judge's, the registry's page answering null), `"import"`, or null
 * when no die is set anywhere.
 * @returns {"character"|"override"|"import"|null}
 */
export function unarmedDieSource(actor) {
  if (characterUnarmedDie(actor)) return "character";
  if (unarmedStrikeDie() === null) return null;
  return unarmedDieCite() ? "import" : "override";
}

/** The page the world's unarmed die was read from, or null: a Judge's override and no import have none. */
export const unarmedDieCite = () => citeOf(RULEDATA_DOC, PRINTED_FIGURE_TABLES.unarmed);

/**
 * The tables of the equipment document the non-proficient package reads
 * (RR 15): the throw of a character of no level, which the book prints by
 * hit dice, and the further penalty such a character takes instead.
 */
export const NON_PROFICIENT_TABLES = Object.freeze({ attackThrow: "zeroLevelAttackThrow", penalty: "nonProficientUse" });

/**
 * The figures of the non-proficient package as the Judge's import holds
 * them; a figure not yet imported is null and the row it sizes is left off.
 * @returns {{attackThrow: number|null, zeroLevelPenalty: number|null}}
 */
export function nonProficientFigures() {
  const tables = hasDoc(RULEDATA_DOC) ? (getDoc(RULEDATA_DOC)?.tables ?? {}) : {};
  const read = (table, key) => {
    const v = Number(tables[table]?.[key]);
    return Number.isFinite(v) ? v : null;
  };
  return {
    attackThrow: read(NON_PROFICIENT_TABLES.attackThrow, "attackThrow"),
    zeroLevelPenalty: read(NON_PROFICIENT_TABLES.penalty, "zeroLevelPenalty"),
  };
}

/** The system's kinds of attack, as its `ATTACK_TYPE` spells them. */
export const ATTACK_TYPE = Object.freeze({ melee: "melee", missile: "missile", thrown: "thrown" });
/** The system's damage modes, as its `DAMAGE_MODE` spells them. */
export const DAMAGE_MODE = Object.freeze({ base: "base", alternate: "alternate" });

const num = (v) => Number(v ?? 0) || 0;
const abilityMod = (actor, key) => num(actor?.system?.scores?.[key]?.mod);
const label = (key, data, fallback) => {
  const full = `${LANG}.attack.${key}`;
  return game?.i18n?.has?.(full) ? game.i18n.format(full, data) : fallback;
};

/**
 * How much a damage-attribute substitution changes a damage roll STR
 * modifies: the DIFFERENCE between the substitute and STR, so equal scores
 * cancel to nothing. An attribute the actor does not carry is a typo in
 * someone's ability, not a substitution.
 * @returns {{delta:number, attribute:string}|null} null when nothing applies.
 */
export function damageAttributeDelta(actor) {
  const attribute = stringFlagValue(actor, EFFECT_DOMAINS.DAMAGE_ATTRIBUTE);
  if (!attribute) return null;
  const scores = actor.system?.scores ?? {};
  if (scores[attribute]?.mod == null) return null;
  const delta = Number(scores[attribute].mod) - Number(scores.str?.mod ?? 0);
  return Number.isFinite(delta) && delta !== 0 ? { delta, attribute } : null;
}

/**
 * What this feature knows of one weapon in a character's hands: its profile,
 * its loadout entry, and whether the character fights non-proficiently —
 * because of this weapon or of anything else equipped. Null for a body that
 * is not a character, an item that is not a weapon, and a natural attack (the
 * weapon's `naturalWeapon` flag): a natural attack is not proficiency-gated,
 * whoever makes it.
 *
 * The loadout's entry answers for carrying the weapon; a melee swing of
 * something only its throw makes everyone's (a torch) asks again for that
 * attack.
 */
function weaponContext(actor, item, attackType = null) {
  if (actor?.type !== ACTOR_TYPE.character || item?.type !== ITEM_TYPE.weapon || isNaturalAttack(item)) return null;
  const profile = classifyWeapon(item);
  const loadout = getLoadout(actor);
  const entry = item.id ? (loadout.weapons.find((w) => w.item.id === item.id) ?? null) : null;
  const proficient =
    attackType === ATTACK_TYPE.melee && profile.anyoneThrows
      ? isWeaponProficient(actor, profile, undefined, { attack: ATTACK_TYPE.melee })
      : entry
        ? entry.proficient
        : isWeaponProficient(actor, profile);
  return { profile, loadout, entry, nonProficient: !!loadout.nonProficientUse || !proficient };
}

/**
 * The rows the scoped domains' effects add to one attack, each labelled with
 * the name of the effect that wrote it: the natural domains on a natural attack
 * (`isNaturalAttack`, so a weapon marked as the wielded kind takes nothing) and
 * the thrown domains on an attack of the system's kind `thrown` (a weapon that
 * can be thrown and is swung takes nothing). An effect that carries a condition
 * is an election no automation makes: its row joins only when `elected` holds
 * the effect's id, as `sumEffectModifiers` leaves it out of an always-on sum.
 * Not tied to a character: an NPC wearing the item gets the rows too.
 * @param {Actor} actor
 * @param {Item|null} item  the weapon
 * @param {string} attackType  the system's kind of attack in flight
 * @param {"attack"|"damage"} side  the throw or the damage roll
 * @param {Set<string>} [elected]  the ids of the effects elected for this attack
 * @returns {Array<{label: string, value: number}>}
 */
export function scopedRows(actor, item, attackType, side, elected = new Set()) {
  if (!actor) return [];
  const damage = side === "damage";
  const domains = [];
  if (isNaturalAttack(item)) domains.push(damage ? EFFECT_DOMAINS.DAMAGE_NATURAL : EFFECT_DOMAINS.ATTACK_NATURAL);
  if (attackType === ATTACK_TYPE.thrown) domains.push(damage ? EFFECT_DOMAINS.DAMAGE_THROWN : EFFECT_DOMAINS.ATTACK_THROWN);
  return domains
    .flatMap((domain) => collectEffectModifiers(actor, domain))
    .filter((m) => m.value && (!m.situational || elected.has(m.effectId)))
    .map((m) => ({ label: m.label, value: m.value }));
}

/**
 * The conditional effects an attack can be offered for election: those that
 * write a natural domain or mark where the weapon is a natural attack, and
 * those that write a thrown one where the attack is thrown, or where its kind is
 * not yet chosen (the system's dialog chooses it) and the weapon offers a throw.
 * @param {Actor} actor
 * @param {Item|null} item  the weapon
 * @param {string|null} attackType  the kind the attack was asked with, or null
 * @returns {{id: string, label: string, condition: string}[]}
 */
export function electableEffects(actor, item, attackType) {
  if (!actor || item?.type !== ITEM_TYPE.weapon) return [];
  const D = EFFECT_DOMAINS;
  const domains = [];
  if (isNaturalAttack(item)) domains.push(D.ATTACK_NATURAL, D.DAMAGE_NATURAL, D.EXTRAORDINARY_NATURAL);
  const thrown = attackType == null ? (item.system?.getAttackTypes?.() ?? []).includes(ATTACK_TYPE.thrown) : attackType === ATTACK_TYPE.thrown;
  if (thrown) domains.push(D.ATTACK_THROWN, D.DAMAGE_THROWN, D.EXTRAORDINARY_THROWN);
  return domains.length ? conditionalEffects(actor, domains) : [];
}

/**
 * Does this weapon deal extraordinary damage in this attack? Yes when the
 * system's own mark on its base damage says so (lib `extraordinaryOf`), when it
 * is a natural attack and the wearer has `extraordinaryNatural`, or when the
 * attack is thrown and the wearer has `extraordinaryThrown`. Silver is not an
 * answer: the defence stage counts it only against a band with a silver flaw.
 * The wearer's marks are read from the actor, a monster included, and the
 * answer reaches the card through the seam's `extraordinary` question. A mark
 * an effect carrying a condition writes counts only for an attack that elected it.
 * @param {Item} item  the weapon
 * @param {object} [attack]
 * @param {Actor|null} [attack.actor]  the wearer
 * @param {string|null} [attack.attackType]  the system's kind of attack
 * @param {Set<string>} [attack.elected]  the ids of the effects elected for this attack
 * @param {boolean} [attack.own]  the weapon's own mark where it is already held:
 *   the seam writes its answer onto the prepared field while an attack runs, so
 *   it passes the mark the weapon had before
 * @returns {boolean}
 */
export function dealsExtraordinaryDamage(item, { actor = null, attackType = null, own = extraordinaryOf(item), elected = new Set() } = {}) {
  if (own) return true;
  if (!actor) return false;
  if (isNaturalAttack(item) && hasEffectFlag(actor, EFFECT_DOMAINS.EXTRAORDINARY_NATURAL, { elected })) return true;
  return attackType === ATTACK_TYPE.thrown && hasEffectFlag(actor, EFFECT_DOMAINS.EXTRAORDINARY_THROWN, { elected });
}

/**
 * The rows this feature adds to the attack throw of one attack: the weapon's
 * (`weaponThrowRows`), then the natural- and thrown-attack bonuses effects write
 * (`scopedRows`).
 *
 * @param {Actor} actor
 * @param {Item} item  the weapon
 * @param {string} attackType  the system's kind: melee, missile or thrown
 * @param {{maneuver?: string|null, elected?: Set<string>}} [options] a manoeuvre
 *   declared with the attack, and the ids of the effects elected for it
 * @returns {Array<{label: string, value: number}>}
 */
export function attackThrowRows(actor, item, attackType, options = {}) {
  return [...weaponThrowRows(actor, item, attackType, options), ...scopedRows(actor, item, attackType, "attack", options.elected)];
}

/**
 * The weapon's own rows on the attack throw.
 *
 * Non-proficient use is one labelled row for the whole package (the untrained
 * throw and the cancelled attribute bonus). Weapon Finesse applies only when
 * DEX is the better score, and never while non-proficiently equipped.
 *
 * @param {Actor} actor
 * @param {Item} item  the weapon
 * @param {string} attackType  the system's kind: melee, missile or thrown
 * @param {{maneuver?: string|null}} [options]  a manoeuvre declared with the attack
 * @returns {Array<{label: string, value: number}>}
 */
function weaponThrowRows(actor, item, attackType, { maneuver = null } = {}) {
  const c = weaponContext(actor, item, attackType);
  // A monster has no loadout: its weapon is classified from the item alone, and
  // only the manoeuvre's row applies.
  if (!c) return item?.type === ITEM_TYPE.weapon ? maneuverThrowRows(actor, classifyWeapon(item), maneuver) : [];
  const rows = [];
  if (c.nonProficient) {
    const level = num(actor.system?.details?.level ?? 1);
    const figures = nonProficientFigures();
    let penalty = 0;
    // 1st level and up attacks with the throw of a character of no level; one
    // with no level already fights with it and takes the further penalty
    // instead. A wearer a worn piece marks (`loadout.wearerMarked`) fights as a
    // non-proficient character of no level, so a character of 1st level or
    // more takes both terms. Each figure applies once imported and never
    // before, and the difference needs the actor's own throw to be a number.
    if (level >= 1) {
      const own = numOrNull(actor.system?.attack?.throw);
      if (figures.attackThrow != null && own != null) penalty += own - figures.attackThrow;
    }
    if ((level < 1 || c.loadout.wearerMarked) && figures.zeroLevelPenalty != null) penalty += figures.zeroLevelPenalty;
    // No attribute BONUS on the throw, whatever the level: a penalty is not a
    // bonus and still applies, so only a positive modifier is cancelled. The
    // system adds STR to a melee throw and DEX to the others.
    const attr = abilityMod(actor, attackType === ATTACK_TYPE.melee ? "str" : "dex");
    if (attr > 0) penalty -= attr;
    if (penalty) rows.push({ label: label("nonProficient", {}, "Non-proficient"), value: penalty });
  } else if (
    attackType === ATTACK_TYPE.melee &&
    finesseTakes(c.profile.size) !== false &&
    hasEffectFlag(actor, EFFECT_DOMAINS.FINESSE)
  ) {
    const str = abilityMod(actor, "str");
    const dex = abilityMod(actor, "dex");
    if (dex > str) rows.push({ label: label("finesse", {}, "Weapon Finesse"), value: dex - str });
  }
  rows.push(...maneuverThrowRows(actor, c.profile, maneuver));
  return rows;
}

/** The attack throw's row for a manoeuvre declared with the attack: its penalty, the weapon's hooked part included. Empty while the manoeuvre overlay is off. */
function maneuverThrowRows(actor, profile, maneuver) {
  if (!maneuver || !MANEUVERS[maneuver] || !maneuverOverlayEnabled()) return [];
  const man = maneuverMods(actor, profile, maneuver, { hooked: profile.hooked });
  return man?.attackPenalty ? [{ label: MANEUVERS[maneuver].label, value: man.attackPenalty }] : [];
}

/** A rider's dice: a die count and a face count, nothing else. */
const RIDER_DICE = /^\d+d\d+$/;

/**
 * The damage rows the actor's rider abilities add for a manoeuvre: one signed
 * dice fragment per `maneuverRider` row that names it, labelled with the
 * carrier's name and page. Empty with no manoeuvre or with the manoeuvre
 * overlay off.
 */
function riderRows(actor, maneuver) {
  if (!maneuver || !maneuverOverlayEnabled()) return [];
  const out = [];
  for (const { item, spec } of consumedRows(actor, "maneuverRider")) {
    const dice = String(spec.dice ?? "").trim();
    if (!RIDER_DICE.test(dice) || !Array.isArray(spec.maneuvers) || !spec.maneuvers.includes(maneuver)) continue;
    const cite = String(item?.getFlag?.(MODULE_ID, "cookbook")?.cite ?? item?.flags?.[MODULE_ID]?.cookbook?.cite ?? "").trim();
    out.push({ label: cite ? `${item.name} (${cite})` : String(item.name ?? ""), value: `+${dice}` });
  }
  return out;
}

/**
 * The damage roll's rows from the attacker, as this feature leaves them.
 *
 * A weapon that takes no damage bonus deals its bare die: every positive row
 * the body brings is left out and every penalty stays. Otherwise a
 * damage-attribute substitution adds its difference to every roll STR
 * modifies — a melee attack, a thrown weapon at range — which the system has
 * already given STR.
 *
 * The natural- and thrown-attack bonuses effects write (`scopedRows`) follow,
 * and a manoeuvre declared with the attack adds the rider rows of the actor's
 * abilities that name it (`riderRows`), after the rows above.
 *
 * @param {Actor} actor
 * @param {Item} item  the weapon
 * @param {string} attackType
 * @param {Array<{label: string, value: number|string}>} rows  the attacker's rows so far
 * @param {{maneuver?: string|null, elected?: Set<string>}} [options]  the manoeuvre
 *   declared with the attack, and the ids of the effects elected for it
 * @returns {Array<{label: string, value: number|string}>}
 */
export function damageRows(actor, item, attackType, rows, { maneuver = null, elected } = {}) {
  // The effect rows follow the weapon's own filtering: a torch's rule is about the body's bonuses, not an item's.
  const own = [...ownDamageRows(actor, item, attackType, rows), ...scopedRows(actor, item, attackType, "damage", elected)];
  const rider = riderRows(actor, maneuver);
  return rider.length ? [...own, ...rider] : own;
}

/** The damage rows this feature leaves the attacker's, without a manoeuvre's rider. */
function ownDamageRows(actor, item, attackType, rows) {
  const c = weaponContext(actor, item);
  if (!c) return rows;
  const special = c.profile.special ?? [];
  if (special.includes("noDamageBonus")) return rows.filter((m) => !(typeof m.value === "number" && m.value > 0));
  if (attackType !== ATTACK_TYPE.melee && attackType !== ATTACK_TYPE.thrown) return rows;
  const sub = damageAttributeDelta(actor);
  if (!sub) return rows;
  const attribute = sub.attribute.toUpperCase();
  return [...rows, { label: label("substitute", { attribute }, `${attribute} for Strength`), value: sub.delta }];
}

/**
 * The kinds of attack a weapon offers: the system's own, and the throw the
 * weapon table knows of where the item does not declare one.
 */
export function attackTypesFor(item, types) {
  if (item?.type !== ITEM_TYPE.weapon) return types;
  const out = [...types];
  if (classifyWeapon(item).thrown && !out.includes(ATTACK_TYPE.thrown)) out.push(ATTACK_TYPE.thrown);
  return out;
}

/**
 * The grip a weapon is held in now, and the die it deals there: the one
 * answer every surface that shows a melee die or sends a damage mode reads.
 *
 * The grip is the loadout's (`wieldTwoHanded`): a chosen grip, or the auto
 * grip, which takes the second hand only while nothing else wants it. The
 * ALTERNATE die answers only where the weapon has one to offer (the item's own
 * alternate, or the two-handed figure of a versatile weapon's row); a weapon
 * held in both hands with no such die deals its own. A weapon that is not
 * drawn, a non-character, and any attack but a melee swing answer the base die.
 *
 * Pure: reads the documents and returns data; the tooltip is worded apart
 * (`heldDieTip`).
 *
 * @param {Actor|null} actor
 * @param {Item} item the weapon
 * @param {string} [attackType] only a melee attack takes the two-handed die
 * @returns {{mode: string, twoHanded: boolean, versatile: boolean, formula: string,
 *   declared: boolean, key: string|null}}
 *   `mode` is the damage mode to send; `twoHanded` the hold itself, whether or
 *   not a die differs; `versatile` that the weapon offers a choice of grip;
 *   `formula` the die dealt in that mode ("" when none is stated); `declared`
 *   whether the item states that die itself; `key` the weapon-table row, or null
 */
export function heldGrip(actor, item, attackType = ATTACK_TYPE.melee) {
  const profile = item?.type === ITEM_TYPE.weapon ? classifyWeapon(item) : null;
  const own = String(damageFormulaOf(item) ?? "").trim();
  const base = { mode: DAMAGE_MODE.base, twoHanded: false, versatile: false, formula: own || profile?.damage || "", declared: !!own, key: profile?.key ?? null };
  if (!profile || attackType !== ATTACK_TYPE.melee) return base;
  const stated = !!profile.stated2h;
  const offered = !!profile.damage2h && (canOneHand(profile) || stated);
  const versatile = offered && canOneHand(profile);
  if (actor?.type !== ACTOR_TYPE.character || !item.id) return { ...base, versatile };
  const entry = getLoadout(actor).weapons.find((w) => w.item.id === item.id);
  if (!entry?.wieldTwoHanded) return { ...base, versatile };
  if (!offered) return { ...base, twoHanded: true, versatile };
  return { mode: DAMAGE_MODE.alternate, twoHanded: true, versatile, formula: profile.damage2h, declared: stated, key: profile.key };
}

/**
 * The damage modes a weapon offers for one kind of attack, first mode the
 * default. A medium melee weapon the table prints a two-handed die for
 * offers the ALTERNATE mode whether or not the item has one written in; the
 * mode asked for goes first, and a caller that asks for none gets the grip
 * the weapon is held in (`heldGrip`).
 *
 * @param {Actor|null} actor
 * @param {Item} item
 * @param {string} attackType
 * @param {string[]} modes  the system's answer
 * @param {string|null} [preferred]  the mode a caller asked to open on
 */
export function damageModesFor(actor, item, attackType, modes, preferred = null) {
  if (item?.type !== ITEM_TYPE.weapon) return modes;
  const profile = classifyWeapon(item);
  let out = [...modes];
  if (attackType === ATTACK_TYPE.melee && profile.damage2h && canOneHand(profile) && !out.includes(DAMAGE_MODE.alternate)) {
    out.push(DAMAGE_MODE.alternate);
  }
  const want = preferred || heldGrip(actor, item, attackType).mode;
  if (want && out.includes(want)) out = [want, ...out.filter((m) => m !== want)];
  return out;
}

/**
 * The system's kind of attack a weapon's attack row sends: the melee row is a
 * melee attack, and the missile row is the system's "thrown" where the weapon
 * offers it and a missile attack otherwise. The one answer the roll and the
 * tooltips that name its parts read.
 *
 * @param {Item} item the weapon
 * @param {string} key the row's mode, `melee` or `missile` (the part of `atk:<mode>` after the colon)
 */
export function attackTypeOfRow(item, key) {
  if (key !== "missile") return ATTACK_TYPE.melee;
  const types = item?.system?.getAttackTypes?.() ?? [];
  return types.includes(ATTACK_TYPE.missile) ? ATTACK_TYPE.missile : types.includes(ATTACK_TYPE.thrown) ? ATTACK_TYPE.thrown : ATTACK_TYPE.missile;
}

/**
 * The die a damage mode deals: the system's, else, for an ALTERNATE the item
 * leaves blank or holds only as the system's fill, the profile's two-handed die.
 * A formula that is not the item's stored alternate is another contributor's answer and stands.
 */
export function damageFormulaFor(item, mode, formula) {
  if (mode !== DAMAGE_MODE.alternate || item?.type !== ITEM_TYPE.weapon) return formula;
  const text = String(formula ?? "").trim();
  if (text && text !== String(item.system?.damage?.alternate?.formula ?? "").trim()) return formula;
  return classifyWeapon(item).damage2h ?? formula;
}
