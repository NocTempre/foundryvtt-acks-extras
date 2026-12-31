/* global game, CONFIG, Hooks, libWrapper, ChatMessage */
/**
 * The attack throw's seam: what this module adds to the system's own attack
 * pipeline, and the two hooks other features hang off it.
 *
 * The system rolls every attack through `AcksActor#makeAttackThrow`, which
 * builds the throw from LABELLED MODIFIERS it asks the data models for —
 * `getAttackThrowModifiers(attackType)` and `getDamageModifiers(attackType)`
 * on the attacker's model, the same pair with no argument on the weapon's —
 * and from the weapon's `getAttackTypes()`, `getDamageModes(attackType)` and
 * `getDamageFormula(mode)`. The dialog's live preview and the skipped-dialog
 * roll ask the same questions, so one answer serves both.
 *
 * This file wraps those questions (one libWrapper WRAPPER per method) and
 * answers them from a set of CONTRIBUTORS: the conditions, the equipment
 * feature's per-weapon modifiers, and whatever else a feature registers. A
 * contributor sees the attack in flight — attacker, weapon, target, options —
 * because `makeAttackThrow` is wrapped too, and the wrapper holds the attack's
 * context for the attacker while the system builds and rolls it. A sheet
 * rendering its attack boxes asks the same questions with no attack in
 * flight, and gets the system's own answer.
 *
 * What the system's throw has no place for — a damage roll scaled by a
 * factor, a throw waived outright — is told to the table as a notice, never
 * faked as a large bonus. See docs/lib/DECISIONS.md, "The attack seam rides
 * the system's labelled modifiers".
 *
 * A spell's damage rides the same pipeline as a fourth kind of attack,
 * `MAGIC_ATTACK_TYPE`, through a CARRIER: an unsaved weapon parented to the
 * caster, known by identity (`isSpellCarrier`), never by a flag. For a carrier
 * the weapon questions answer the one kind, the attack throw is built from
 * the row's delivery kind while the context keeps the kind `magic`, and the
 * damage starts from nothing but the carrier's own formula and the rows a
 * caller passed. A contributor sees a carrier's attack or damage only where
 * it declared `carriers` for that question. See docs/lib/DECISIONS.md, "A
 * spell's damage is a fourth attack type on a carrier".
 *
 * The system's Apply button writes raw hit points and cannot be wrapped, so
 * the card of every attack in flight loses it before it is stored and gains a
 * stamp of the weapon's damage (`ATTACK_APPLY_FLAG`); `attack-apply.mjs` draws
 * the press that applies it through the target's defenses.
 *
 * The card of every attack in flight whose target holds condition steps inside
 * its Armor Class also gains a stamp naming them (`TARGET_AC_FLAG`), read at
 * the roll through a reader slot (`setTargetAcReader`) so that this file
 * imports nothing from the conditions' readers; `attack-card-target-ac.mjs`
 * draws the line. A card likewise takes the bars its attack told
 * (`ATTACK_BARS_FLAG`), asked of the contributors' `cardBars` as the card is
 * made; `attack-bars.mjs` draws them.
 */
import { MODULE_ID } from "../constants.mjs";
import { automationOn } from "../automations.mjs";
import { ATTACK_KINDS } from "../conditions.mjs";
import { DAMAGE_TYPES, ITEM_TYPE } from "../vocab.mjs";
import { silverOf } from "../damage-type.mjs";
import { dividesByDice } from "../dice-parts.mjs";
import { gateVerdict } from "../typed-modifiers.mjs";
import { notifyFault, notifyGuidance } from "../notify.mjs";
import { isNotInHand } from "../tables.mjs";

/** The attack kind a spell's damage is made under. Core has three; this is the fourth, registered by this seam. */
export const MAGIC_ATTACK_TYPE = "magic";

/** The key under `flags[MODULE_ID]` that marks an attack card a spell's cast already owns. */
export const MAGIC_ATTACK_FLAG = "magicAttack";

/** The core damage mode the carrier's formula is read in. */
const BASE_MODE = "base";

/** Where core's translations keep the label of an attack kind, by path. */
const TYPE_LABEL_PATH = `ACKS.throw.attackType.${MAGIC_ATTACK_TYPE}`;

/**
 * Fired as an attack begins, with `(actor, ctx)`, before the system builds the
 * throw. `ctx.terms` and `ctx.damageTerms` are mutable lists of `{label,
 * value}` rows added to the attack throw and the damage roll whatever the
 * attack's kind turns out to be; `ctx.item`, `ctx.target` and `ctx.options`
 * are what the attack was asked with and `ctx.token` is the attacker's token. A contributor that needs the attack's
 * kind registers through `addAttackContributor` instead.
 */
export const PRE_ATTACK_HOOK = "acksLibPreAttackRoll";

/**
 * Fired once the attack has RESOLVED, with `(actor, ctx, outcome)` — the seam
 * for consequences that hang off an attack having happened at all (ammunition
 * spent, the mounted overlay's staying-mounted saves). `outcome` is the
 * system's `TAttackThrowOutcome`; listeners must not mutate it. A cancelled
 * dialog fires nothing.
 */
export const POST_ATTACK_HOOK = "acksLibPostAttackRoll";

/** The attacks in flight, by attacker. */
const inFlight = new WeakMap();

/**
 * The attack an actor is making right now, or null. A contributor asked a
 * question outside an attack (a sheet drawing its attack boxes) reads null.
 */
export const attackInFlight = (actor) => (actor ? (inFlight.get(actor) ?? null) : null);

/**
 * The registered contributors, in registration order. Each is an object with
 * any of:
 *
 *   attack(ctx, attackType, modifiers)      → modifiers for the attack throw
 *   damage(ctx, attackType, modifiers)      → modifiers for the damage roll
 *   attackTypes(item, types)                → the kinds of attack a weapon offers
 *   attackTypesLast(item, types)            → the same list, asked after every
 *                                              `attackTypes` answer: a contributor that
 *                                              drops a kind does it here, so none adds it back.
 *                                              It only removes kinds, never adds one, so two
 *                                              answers give the same list in either order
 *   damageModes(item, attackType, modes)    → the grips a weapon offers, first is the default
 *   damageFormula(item, mode, formula)      → the die a grip deals
 *   extraordinary(ctx, attackType, current) → whether the weapon's damage is
 *                                              extraordinary in this attack, a
 *                                              boolean; `current` is the weapon's own
 *                                              mark (`markExtraordinary`)
 *   ready({actor, item})                    → a promise the attack waits for before
 *                                              it is built: what the contributor
 *                                              answers from must have loaded
 *   carriers: ["attack"|"damage"]           → the questions it answers for a spell
 *                                              carrier's attack; absent, it is
 *                                              never asked for one
 *   refuses(ctx)                            → a synchronous answer asked once per attack,
 *                                              after `ready` and before `prepare`; `true`
 *                                              cancels the attack, which then rolls nothing
 *                                              and posts no card. Part reads
 *                                              (`previewAttack`, `attackThrowRowsOf`,
 *                                              `weaponThrowRowsOf`) never ask it; a throw is
 *                                              logged and counts as not refusing
 *   prepare(ctx)                            → a promise asked once per attack, after
 *                                              `ready` and before the throw is built;
 *                                              resolving `false` cancels the attack,
 *                                              which then rolls nothing
 *   cardBars(ctx, kind, lines)              → the lines of bars the attack's card carries
 *                                              (`ATTACK_BARS_FLAG`), asked as the card is made,
 *                                              for the kind the throw was made with (`cardKindOf`)
 *   cardFlags(ctx, kind, pairs)             → `[key, data]` pairs stored under the module's
 *                                              flags on a weapon attack's card as it is made
 *   hitMarks(ctx, kind, pairs)              → `[key, value]` pairs written over the stamp a
 *                                              hit's Apply reads (`ATTACK_APPLY_FLAG`), which
 *                                              `ctx.hit` holds a copy of as it stands before them
 *
 * Each receives the list so far and returns the list to go on with, so a
 * contributor may add rows, drop rows, or reorder. A row is `{label, value}`,
 * `value` a number or a signed formula fragment, as the system's own are.
 * For a carrier's attack, `attackType` is the DELIVERY kind (`melee` or
 * `missile`), and `ctx.type` stays `magic`.
 */
const contributors = [];

/** @type {Map<unknown, import("../automations.mjs").AutomationKey>} the Automations switch each contributor answers to, where it has one */
const switches = new Map();

/**
 * Register a contributor, asked only while the switch `key` names is on; the same object is registered once.
 * @param {object | null} contributor
 * @param {import("../automations.mjs").AutomationKey} [key]
 */
export function addAttackContributor(contributor, key) {
  if (contributor && typeof contributor === "object" && !contributors.includes(contributor)) contributors.push(contributor);
  if (key) switches.set(contributor, key);
}

/** @type {(contributor: unknown) => boolean} whether a contributor's switch is on, or it has none */
const isOn = (contributor) => {
  const key = switches.get(contributor);
  return key === undefined || automationOn(key);
};

/** How many reads of an attack's parts (`readQuietly`) are running. */
let partReads = 0;

/**
 * Run one question through every contributor that answers it; an answer is a
 * list, a string or a boolean, and any other leaves what the list held. A
 * contributor that throws is skipped for that question, but a part read passes
 * on a table not in hand, so the sheet that asked waits for it. `carried` names the
 * question of a spell carrier's attack being answered; only a contributor that
 * listed it in `carriers` is asked.
 */
function ask(question, args, initial, carried = null) {
  let out = initial;
  for (const c of contributors) {
    if (!isOn(c) || typeof c[question] !== "function") continue;
    if (carried && !(Array.isArray(c.carriers) && c.carriers.includes(carried))) continue;
    try {
      const next = c[question](...args, out);
      if (Array.isArray(next) || typeof next === "string" || typeof next === "boolean") out = next;
    } catch (error) {
      if (partReads > 0 && isNotInHand(error)) throw error;
      console.error(`${MODULE_ID} | an attack contributor failed on ${question}; its answer is left out`, error);
    }
  }
  return out;
}

/**
 * Resolves once every contributor that declares `ready` says it can answer; each is
 * handed the attacker and the item the attack is made with, `{actor, item}`.
 * A contributor whose wait throws is reported and no longer holds the attack. A
 * caller that reads an attack's parts outside a sheet's own table waits awaits it first.
 */
export async function contributorsReady(attack = {}) {
  await Promise.all(
    contributors.map(async (c) => {
      if (!isOn(c) || typeof c.ready !== "function") return;
      try {
        await c.ready(attack);
      } catch (error) {
        console.error(`${MODULE_ID} | an attack contributor failed to get ready; the attack does not wait for it`, error);
      }
    }),
  );
}

/**
 * Asks every contributor that declares `refuses(ctx)`, in registration order,
 * and stops at the first that answers `true`: the attack is not made. One that
 * throws is reported and counts as not refusing.
 * @returns {boolean} whether the attack is refused
 */
function contributorsRefuse(ctx) {
  for (const c of contributors) {
    if (!isOn(c) || typeof c.refuses !== "function") continue;
    try {
      if (c.refuses(ctx) === true) return true;
    } catch (error) {
      console.error(`${MODULE_ID} | an attack contributor failed to judge the attack; it does not refuse it`, error);
    }
  }
  return false;
}

/**
 * Asks every contributor that declares `prepare(ctx)`, in registration order,
 * and stops at the first that resolves `false`: the attack is cancelled. A
 * contributor whose `prepare` throws is reported and does not hold the attack.
 * @returns {Promise<boolean>} whether the attack goes ahead
 */
async function contributorsPrepare(ctx) {
  for (const c of contributors) {
    if (!isOn(c) || typeof c.prepare !== "function") continue;
    try {
      if ((await c.prepare(ctx)) === false) return false;
    } catch (error) {
      console.error(`${MODULE_ID} | an attack contributor failed to prepare; the attack goes ahead without it`, error);
    }
  }
  return true;
}

/** `{label, value}` rows from a hook's term list, dropping what carries no number or formula. */
const rows = (terms) =>
  (terms ?? [])
    .filter((t) => t && (typeof t.value === "number" ? Number.isFinite(t.value) : typeof t.value === "string" && t.value.trim()))
    .map((t) => ({ label: String(t.label ?? ""), value: t.value }));

/* -------------------------------------------- */
/*  Spell carriers                               */
/* -------------------------------------------- */

/**
 * The spell carriers made, by item. Membership is the whole of "is a carrier":
 * a flag survives a copy or a drag, and a real weapon answering as a carrier
 * would lose the rows its own features add.
 */
const carriers = new WeakMap();

/** The delivery kinds a carrier can be thrown as; anything else is read as the first. */
const DELIVERY_KINDS = ["melee", "missile"];
const deliveryKind = (delivery) => (DELIVERY_KINDS.includes(delivery) ? delivery : DELIVERY_KINDS[0]);

/** The core damage-type key for a row's own (`varies` is the system's `variesByWeapon`); unknown keys are dropped. */
const coreDamageTypes = (types) =>
  [...new Set(Array.from(types ?? []).filter((t) => typeof t === "string" && DAMAGE_TYPES[t]).map((t) => (t === "varies" ? "variesByWeapon" : t)))];

/**
 * The creation data of a spell's carrier: a weapon named and drawn as the
 * spell, a melee or missile weapon by the row's delivery, and a base damage
 * that is the row's own formula, damage types and extraordinary mark. The
 * formula is always written, blank for a row with none.
 *
 * @param {object} row  a spell's effect row
 * @param {{spell?: {name?: string, img?: string}, delivery?: string}} [from]
 */
export function carrierData(row, { spell = null, delivery = null } = {}) {
  const kind = deliveryKind(delivery ?? row?.delivery);
  return {
    name: spell?.name ?? "",
    img: spell?.img,
    type: ITEM_TYPE.weapon,
    system: {
      melee: kind === "melee",
      missile: kind === "missile",
      damage: {
        base: {
          formula: typeof row?.roll === "string" ? row.roll : "",
          types: coreDamageTypes(row?.damage),
          extraordinary: row?.extraordinary === true,
        },
      },
    },
  };
}

/**
 * Build a spell's carrier: an unsaved weapon parented to the caster, recorded
 * by identity. `cast` is `{spell, castId, rowKey, delivery}`; the delivery
 * defaults to the row's.
 *
 * @param {Actor} actor  the caster
 * @param {object} row  the effect row being rolled
 * @param {{spell?: Item, spellUuid?: string, castId?: string, rowKey?: string, delivery?: string}} [cast]
 * @returns {Item}
 */
export function spellCarrier(actor, row, cast = {}) {
  const delivery = deliveryKind(cast.delivery ?? row?.delivery);
  const item = new CONFIG.Item.documentClass(carrierData(row, { spell: cast.spell, delivery }), { parent: actor });
  carriers.set(
    item,
    Object.freeze({
      castId: cast.castId ?? null,
      rowKey: cast.rowKey ?? row?.key ?? "",
      spellUuid: cast.spell?.uuid ?? cast.spellUuid ?? null,
      delivery,
      row: { ...row },
    }),
  );
  return item;
}

/** Whether `item` is a carrier `spellCarrier` made, by identity. */
export const isSpellCarrier = (item) => carriers.has(item);

/** What a carrier was made for, `{castId, rowKey, spellUuid, delivery, row}`, or null for anything else. */
export const carrierOf = (item) => carriers.get(item) ?? null;

/** The carrier a context's attack of this kind is made with, or null: only the `magic` kind of a carrier. */
const carrierAttack = (ctx, attackType) => (attackType === MAGIC_ATTACK_TYPE && ctx?.item ? carrierOf(ctx.item) : null);

/**
 * The attack throw's modifiers for an attacker's data model: the system's
 * own, then every contributor's, then the rows the pre-attack hook placed.
 * With no attack in flight the system's answer stands. For a spell carrier
 * `base` is the system's answer for the DELIVERY kind, the contributors that
 * opted in are asked with that kind, and `ctx.type` stays `magic`.
 *
 * @param {object} system  the attacker's data model (`this` in `getAttackThrowModifiers`)
 * @param {string} attackType
 * @param {Array<{label: string, value: number|string}>} base  the model's own rows
 * @returns {Array<{label: string, value: number|string}>}
 */
export function attackThrowModifiersFor(system, attackType, base) {
  const ctx = attackInFlight(system?.parent);
  if (!ctx) return base;
  const carrier = carrierAttack(ctx, attackType);
  if (carrier) return [...ask("attack", [ctx, carrier.delivery], [...(base ?? [])], "attack"), ...rows(ctx.terms)];
  ctx.type = attackType;
  return [...ask("attack", [ctx, attackType], [...(base ?? [])]), ...rows(ctx.terms)];
}

/**
 * The damage roll's modifiers for an attacker's data model; see
 * `attackThrowModifiersFor`. A spell carrier's damage starts from nothing: the
 * system's answer for the `magic` kind is left out, the contributors that
 * opted in are asked, and the rows a caller passed follow.
 * @param {object} system
 * @param {string} attackType
 * @param {Array<{label: string, value: number|string}>} base
 * @returns {Array<{label: string, value: number|string}>}
 */
export function damageModifiersFor(system, attackType, base) {
  const ctx = attackInFlight(system?.parent);
  if (!ctx) return base;
  if (carrierAttack(ctx, attackType)) return [...ask("damage", [ctx, attackType], [], "damage"), ...rows(ctx.damageTerms)];
  return [...ask("damage", [ctx, attackType], [...(base ?? [])]), ...rows(ctx.damageTerms)];
}

/**
 * A base list and labelled modifiers as one formula, as the system's own
 * modified formula writes it: each value carries an explicit sign, a
 * zero-valued one is left out, and the parts are joined by spaces
 * (`1d4 + 2 - 1`).
 *
 * @param {string} base  a dice formula
 * @param {Array<{label: string, value: number|string|null}>} modifiers
 * @returns {{formula: string, modifiers: Array<{label: string, value: string}>}}
 */
export function modifiedFormula(base, modifiers = []) {
  const effective = [];
  for (const { label, value } of modifiers ?? []) {
    const signed = signedValue(value);
    if (signed && Number(signed) !== 0) effective.push({ label, value: signed });
  }
  const parts = [base];
  for (const { value } of effective) parts.push(value.charAt(0), value.slice(1).trim());
  return { formula: parts.join(" "), modifiers: effective };
}

/** A modifier value as text with an explicit sign, or "" when it is empty. */
function signedValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return value < 0 ? `${value}` : `+${value}`;
  const text = `${value}`.trim();
  if (!text) return "";
  return text.startsWith("+") || text.startsWith("-") ? text : `+${text}`;
}

/**
 * The damage roll a carrier would make with no attack throw, in the shape
 * the system's builder gives a roll (`{formula, data, modifiers, types,
 * extraordinary}`), or null when the carrier has no formula. It asks the
 * same two questions the builder asks, `getDamageModifiers("magic")` on the
 * caster and `getDamageModifiers()` on the carrier, with an attack context
 * held around them and no target in it, so a contributor that opted in answers
 * as it would inside a throw. No damage floor applies: the printed floor is
 * an attack's.
 *
 * @param {Actor} actor  the caster
 * @param {Item} carrier  a carrier `spellCarrier` made
 * @param {{terms?: Array<{label: string, value: number|string}>}} [extra]  damage rows from the caller
 */
export async function magicDamageSpec(actor, carrier, { terms = [] } = {}) {
  if (!actor || !isSpellCarrier(carrier)) return null;
  const formula = String(carrier.system?.getDamageFormula?.(BASE_MODE) ?? "").trim();
  if (!formula) return null;
  await contributorsReady({ actor, item: carrier });
  const ctx = attackContext(actor, { item: carrier, attackType: MAGIC_ATTACK_TYPE, acksLib: { damageTerms: terms } });
  // A no-throw damage has nobody it is thrown at; the conditions' reading of a target is not asked.
  ctx.target = null;
  ctx.targetActor = null;
  ctx.targetName = null;
  ctx.conditionsTold = true;
  const prior = inFlight.get(actor) ?? null;
  inFlight.set(actor, ctx);
  let modifiers;
  try {
    modifiers = [...(actor.system?.getDamageModifiers?.(MAGIC_ATTACK_TYPE) ?? []), ...(carrier.system?.getDamageModifiers?.() ?? [])];
  } finally {
    if (prior) inFlight.set(actor, prior);
    else inFlight.delete(actor);
  }
  const base = carrier.system?.damage?.base;
  const made = modifiedFormula(formula, modifiers);
  return {
    formula: made.formula,
    data: actor.getRollData?.() ?? {},
    modifiers: made.modifiers,
    types: Array.from(base?.types ?? []),
    extraordinary: base?.extraordinary === true,
  };
}

/* -------------------------------------------- */
/*  A read of the attack's parts                 */
/* -------------------------------------------- */

/** A told-set that has already told everything: a read of the parts is silent, so a contributor that would notify finds its notice told. */
const TOLD_ALREADY = Object.freeze({ has: () => true, add() {} });

/**
 * The parts an attack would carry, read with no throw made: the same four
 * questions the system's builder asks (`buildAttackThrow`), the attacker's
 * attack and damage modifiers for the kind and the weapon's own, asked while a
 * context for the attack is held so every contributor answers as it would inside
 * the throw. Front attack, no target, no situational modifier: a target, a
 * range band and a direction are the dialog's choices, so the rows that wait
 * on them are not here.
 *
 * Read-only. Nothing is written, no card is posted, and the conditions' and
 * the roll modifiers' notices are told already (`conditionsTold`, `rollModsTold`)
 * so a sheet drawing this on every render notifies nobody. The contributors'
 * `ready` and `prepare` are skipped (the first waits, the second may ask), and
 * `getDamageFormula` is never asked, so the dice are the caller's. The rows a
 * pre-attack listener would place through `ctx.terms` are left out.
 *
 * @param {Actor.Stored} actor  the attacker
 * @param {Item.Stored} item  the weapon
 * @param {{attackType: string, damageMode?: string|null, maneuver?: string|null}} how  the kind of attack the button sends, the grip it opens on, and a manoeuvre declared with it
 * @returns {{attack: Array<{label: string, value: string}>, damage: Array<{label: string, value: string}>, ctx: object}|null}
 *   signed, nonzero rows as the throw's breakdown lists them, and the context
 *   they were read in (a no-target one); null when the question cannot be put
 */
export function previewAttack(actor, item, { attackType, damageMode = null, maneuver = null } = {}) {
  const model = actor?.system;
  if (!attackType || typeof model?.getAttackThrowModifiers !== "function" || item?.type !== ITEM_TYPE.weapon) return null;
  return readQuietly(actor, attackContext(actor, { item, attackType, acksLib: { damageMode, maneuver } }), "the parts of an attack could not be read; the sheet shows none", (ctx) => {
    const attack = [...(model.getAttackThrowModifiers(attackType) ?? []), ...(item.system?.getAttackThrowModifiers?.() ?? [])];
    const damage = [...(model.getDamageModifiers?.(attackType) ?? []), ...(item.system?.getDamageModifiers?.() ?? [])];
    return { attack: modifiedFormula("", attack).modifiers, damage: modifiedFormula("", damage).modifiers, ctx };
  });
}

/**
 * Ask `read` with the attack's no-target context `ctx` held for the attacker,
 * the conditions' and roll modifiers' notices told already, and put back
 * whatever attack was in flight. Null, logged with `failure`, when `read` throws;
 * a table not in hand is thrown on.
 */
function readQuietly(actor, ctx, failure, read) {
  ctx.target = null;
  ctx.targetActor = null;
  ctx.targetName = null;
  ctx.conditionsTold = true;
  ctx.rollModsTold = TOLD_ALREADY;
  const prior = inFlight.get(actor) ?? null;
  inFlight.set(actor, ctx);
  partReads++;
  try {
    return read(ctx);
  } catch (error) {
    if (isNotInHand(error)) throw error;
    console.error(`${MODULE_ID} | ${failure}`, error);
    return null;
  } finally {
    partReads--;
    if (prior) inFlight.set(actor, prior);
    else inFlight.delete(actor);
  }
}

/**
 * The attacker's own throw rows for a kind of attack with no weapon, read
 * quietly (`readQuietly`) and without waiting for any contributor's `ready`.
 * Null when the attacker's model cannot be asked.
 */
function bareRows(actor, attackType, failure) {
  const model = actor?.system;
  if (!attackType || typeof model?.getAttackThrowModifiers !== "function") return null;
  return readQuietly(actor, attackContext(actor, { attackType }), failure, () => modifiedFormula("", [...(model.getAttackThrowModifiers(attackType) ?? [])]).modifiers);
}

/**
 * The system's kind of attack a weapon's attack row sends: the melee row is a
 * melee attack, and the missile row is the system's "thrown" where the weapon
 * offers it and a missile attack otherwise. The one answer the roll and every
 * surface that names its parts or its bonus read.
 *
 * @param {Item.Stored} item the weapon
 * @param {string} key the row's mode, `melee` or `missile` (the part of `atk:<mode>` after the colon)
 * @returns {string} `melee`, `missile` or `thrown`
 */
export function attackTypeOfRow(item, key) {
  if (key !== "missile") return "melee";
  const types = item?.system?.getAttackTypes?.() ?? [];
  return types.includes("missile") ? "missile" : types.includes("thrown") ? "thrown" : "missile";
}

/**
 * The one reader of an attack's bonus on the throw: the sum of the rows the
 * attack's own press would carry, and the rows themselves for a tooltip. With
 * a weapon the rows are `previewAttack`'s (the attacker's ability and tweak
 * rows, the weapon's own, and every contributor's: Weapon Finesse, the
 * non-proficient penalty, a manoeuvre-free front attack); with none they are
 * the attacker's own, as the sheet's bare Melee and Missile presses roll. A row
 * that is a dice fragment adds nothing to the figure. A sheet, a card or an
 * export that states a character's attack bonus asks here and never adds its
 * own terms.
 *
 * @param {Actor} actor  the attacker
 * @param {string} attackType  the system's kind the press sends: `melee`, `missile` or `thrown`
 * @param {{item?: Item|null, damageMode?: string|null, maneuver?: string|null}} [how]  the weapon, the grip the press opens on, and a manoeuvre
 * @returns {{total: number, parts: Array<{label: string, value: string}>}|null} null when the question cannot be put
 */
export function attackBonusOf(actor, attackType, { item = null, damageMode = null, maneuver = null } = {}) {
  const parts = item ? (previewAttack(actor, item, { attackType, damageMode, maneuver })?.attack ?? null) : bareRows(actor, attackType, "the parts of an itemless attack could not be read");
  if (!parts) return null;
  return { total: parts.reduce((sum, { value }) => sum + (Number(value) || 0), 0), parts };
}

/**
 * The attacker's own parts of an attack throw of one kind made with no weapon
 * and at no target, read for a throw the caller rolls itself (a grappling
 * hook's): `previewAttack`'s question without the weapon requirement and
 * without the weapon's half. The context is a no-target one (the user's
 * targeted token, and the notices its conditions and roll modifiers would
 * tell, are left out), so the read answers the same whoever has what targeted.
 * Unlike a preview it waits for every contributor's `ready`, so the rows that
 * load their data first are there on a cold client. The rows are the actor's
 * ability and tweak rows with those of the contributors that answer with no
 * weapon (conditions, roll modifiers, roll gates whose gate asks nothing of an
 * item). The range row a dialog would add is the caller's.
 *
 * @param {Actor} actor  the attacker
 * @param {string} attackType  the system's kind: `melee`, `missile` or `thrown`
 * @returns {Promise<Array<{label: string, value: string}>|null>} signed, nonzero rows; null when the question cannot be put
 */
export async function attackThrowRowsOf(actor, attackType) {
  if (!attackType || typeof actor?.system?.getAttackThrowModifiers !== "function") return null;
  await contributorsReady({ actor, item: null });
  return bareRows(actor, attackType, "the parts of an itemless attack could not be read");
}

/**
 * The attacker's parts of an attack of one kind made with a weapon, read for a
 * throw the caller rolls itself: `previewAttack`'s rows (the attacker's own, the
 * weapon's and every contributor's, in a no-target context) after every
 * contributor's `ready`, as `attackThrowRowsOf` waits. Null for a non-weapon or
 * where the question cannot be put.
 *
 * @param {Actor} actor  the attacker
 * @param {Item} item  the weapon
 * @param {string} attackType  `melee`, `missile` or `thrown`
 * @returns {Promise<Array<{label: string, value: string}>|null>}
 */
export async function weaponThrowRowsOf(actor, item, attackType) {
  if (!attackType || item?.type !== ITEM_TYPE.weapon) return null;
  await contributorsReady({ actor, item });
  return previewAttack(actor, item, { attackType })?.attack ?? null;
}

/* -------------------------------------------- */
/*  The attack card a cast owns                  */
/* -------------------------------------------- */

/** The carrier attacks in flight, by the attacker's uuid: `{castId, rowKey, spellUuid}`. */
const carrierInFlight = new Map();

/**
 * Whether a chat message about to be created is the attack card of a carrier
 * attack in flight: the speaker's actor has one, and the content is the
 * system's attack card. Pure over what it is given.
 *
 * @param {{actorUuids?: string[], content?: string}} data  the uuids the speaker's actor may be held under, most exact first (`speakerActorUuids`), and the message's content
 * @param {Map<string, {castId: string|null, rowKey: string, spellUuid: string|null}>} byUuid
 * @returns {{castId: string|null, rowKey: string, spellUuid: string|null}|null}
 */
export function carrierCardMatch({ actorUuids = [], content = "" } = {}, byUuid = carrierInFlight) {
  if (typeof content !== "string" || !content.includes("attack-throw-card")) return null;
  return heldUnder(actorUuids, byUuid);
}

/**
 * The uuids an attack by the speaker's actor may be held under, most exact
 * first. A world actor's sheet makes the attack on the world actor, while
 * core's card names no token and Foundry then picks an unlinked token of that
 * actor on the viewed scene as the speaker, so a token actor is also asked
 * for under its base actor. Nulls and repeats are dropped.
 *
 * @param {Actor|null|undefined} actor  the speaker's actor
 * @returns {string[]}
 */
export function speakerActorUuids(actor) {
  const uuids = [actor?.uuid, actor?.isToken ? actor.token?.baseActor?.uuid : null];
  return uuids.filter((uuid, at) => typeof uuid === "string" && uuid && uuids.indexOf(uuid) === at);
}

/** The entry of `byUuid` held under the first of `uuids` it has one for, or null. */
function heldUnder(uuids, byUuid) {
  for (const uuid of Array.isArray(uuids) ? uuids : []) {
    if (!uuid) continue;
    const held = byUuid.get(uuid);
    if (held) return held;
  }
  return null;
}

/**
 * An attack card's markup without its apply-damage button, and without the
 * button group that button leaves empty. The system's chat handler would write
 * raw hit points from it, outside the one amount path of the cast.
 */
export function stripApplyDamage(html) {
  return String(html ?? "")
    .replaceAll(/<button\b[^>]*data-action="applyDamage"[^>]*>[\s\S]*?<\/button>/g, "")
    .replaceAll(/<div\b[^>]*class="[^"]*\bcard-buttons\b[^"]*"[^>]*>\s*<\/div>/g, "");
}

/** The key under `flags[MODULE_ID]` that holds what a weapon card's Apply press needs (`attack-apply.mjs`). */
export const ATTACK_APPLY_FLAG = "attackApply";

/** The damage of the weapon attacks in flight, by the attacker's uuid: `{types, extraordinary, silver}`. */
const attackDamageInFlight = new Map();

/**
 * The damage an attack made with `item` deals, as the system's builder reads
 * it: the types and the extraordinary mark of its base damage, and whether the
 * weapon is silver (`silverOf`). An attack with no weapon deals
 * damage with no type.
 *
 * @param {Item|null} item
 * @returns {{types: string[], extraordinary: boolean, silver: boolean}}
 */
export function attackDamageOf(item) {
  const base = item?.system?.damage?.base;
  return {
    types: Array.from(base?.types ?? []).filter((t) => typeof t === "string" && t),
    extraordinary: base?.extraordinary === true,
    silver: silverOf(item),
  };
}

/** The `rollOrder` core gives the damage roll of an attack card (the attack's is 1). */
const DAMAGE_ROLL_ORDER = 2;

/**
 * The dice a damage roll held, counting each term's own number (a critical's
 * doubled dice included), or null where no roll is the damage roll or none can
 * be read. The roll is the one core marked `rollOrder` 2.
 *
 * @param {Array<{options?: object, dice?: object[], terms?: object[]}>} [rolls]  a message's rolls
 */
export function damageDiceOf(rolls) {
  const roll = Array.from(rolls ?? []).find((r) => r?.options?.rollOrder === DAMAGE_ROLL_ORDER);
  if (!roll) return null;
  const terms = Array.from(roll.dice ?? (roll.terms ?? []).filter((t) => Number.isFinite(t?.faces)));
  const total = terms.reduce((sum, t) => sum + (Number.isFinite(Number(t?.number)) ? Number(t.number) : 0), 0);
  return total > 0 ? total : null;
}

/** The verdicts of the item gates a reduction may name (`defenses.mjs` `REDUCTION_GATES`) for the weapon of an attack: true, false, or null for a kind nothing answers. */
export function weaponGatesOf(item) {
  return Object.fromEntries(["weaponMundane", "weaponMagical"].map((kind) => [kind, item ? gateVerdict(null, { kind }, { item }) : null]));
}

/**
 * The key under `flags[MODULE_ID]` that holds what a card names inside its
 * target's Armor Class: `{target, rows: [{name, value}]}`, the target's name
 * and each condition effect's own name with its signed step, as they stood when
 * the attack was rolled. A step the target's waiver spares is `{name, waived:
 * true, by: [{name, cite}]}` and carries no figure.
 */
export const TARGET_AC_FLAG = "targetAc";

/**
 * The key under `flags[MODULE_ID]` that holds the bars a card tells: a list of
 * `{key: "forbidden"|"shielded"|"shot", conditions: string[], target?: string, kind?: string,
 * judge?: boolean}`, the condition ids that ruled the attack out (the attacker's,
 * with the kind the throw was made with and whether a Judge's seat made it) or
 * ruled the kind out against the target (the target's) or ruled a shot at it
 * out, as they stood when it was rolled.
 */
export const ATTACK_BARS_FLAG = "attackBars";

/** The attacks in flight, by the attacker's uuid: their contexts, which the bars of a card are read from as it is made. */
const barsInFlight = new Map();

/**
 * The bars an attack's card tells for the kind its throw was made with, from the
 * contributors' `cardBars`, or null where none. Each line is copied to plain data.
 * @param {object} ctx  the attack's context
 * @param {string|null} kind  the kind the throw was made with, as the contributors' readings are keyed (a carrier's is its delivery)
 * @returns {Array<{key: string, conditions: string[], target?: string, kind?: string, judge?: boolean}>|null}
 */
export function cardBarsOf(ctx, kind) {
  const lines = ask("cardBars", [ctx, kind], [])
    .filter((l) => l && typeof l.key === "string" && Array.isArray(l.conditions) && l.conditions.length)
    .map((l) => ({
      key: l.key,
      conditions: l.conditions.map(String),
      ...(typeof l.target === "string" && l.target ? { target: l.target } : {}),
      ...(typeof l.kind === "string" && l.kind ? { kind: l.kind } : {}),
      ...(typeof l.judge === "boolean" ? { judge: l.judge } : {}),
    }));
  return lines.length ? lines : null;
}

/**
 * The flags the contributors store on an attack's card, as an update.
 * @param {unknown} ctx
 * @param {unknown} kind
 * @returns {Record<string, unknown>}
 */
function cardFlagsOf(ctx, kind) {
  /** @type {unknown} */
  const pairs = ask("cardFlags", [ctx, kind], []);
  return Object.fromEntries(/** @type {[string, unknown][]} */ (pairs).map(([key, value]) => [`flags.${MODULE_ID}.${key}`, value]));
}

/** The entities Handlebars writes for the characters it escapes, and the characters they stand for. */
const HTML_ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'", "&#x60;": "`", "&#x3D;": "=" };

/**
 * The kind of attack a system attack card says its throw was made with. The
 * system prints it as the first tag of the card's footer (`getChoiceLabels` in
 * `throw/attack-throw-message.mjs`, from the dialog's submitted choices), and
 * the card carries no flag of it: the card is the one place the chosen kind
 * reaches a message, and a sheet's own reads of the attack (which ask for
 * missile whatever was chosen) say nothing of it. Null where the footer or its
 * first tag names no kind.
 *
 * @param {string} content  the message's content
 * @param {(kind: string) => string} labelOf  the label the system gives a kind
 * @returns {"melee"|"missile"|"thrown"|"magic"|null}
 */
export function cardKindOf(content, labelOf) {
  if (typeof content !== "string") return null;
  const found = /<footer[^>]*attack-throw-card__footer[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/.exec(content);
  if (!found) return null;
  const face = found[1].replaceAll(/&(?:amp|lt|gt|quot|#x27|#x60|#x3D);/g, (entity) => HTML_ENTITIES[entity]).trim();
  return [...ATTACK_KINDS, MAGIC_ATTACK_TYPE].find((kind) => labelOf(kind) === face) ?? null;
}

/** The attacks in flight whose target holds condition steps inside its Armor Class, by the attacker's uuid: `{target, rows}`. */
const targetAcInFlight = new Map();

/** The function that reads a target actor's condition steps, or null until a feature installs one. */
let targetAcReader = null;

/**
 * Install the reader of the condition steps inside a target's Armor Class:
 * `reader(targetActor)` answers `[{name, value}]`, or a waived step as
 * `{name, waived: true, by}`; empty for none. The seam
 * calls it once per attack, before the system rolls, and holds the answer for
 * the card the attack posts. Passing a non-function removes the reader.
 */
export function setTargetAcReader(reader) {
  targetAcReader = typeof reader === "function" ? reader : null;
}

/** The `{name, cite}` sources of a waived row, as plain strings; none where the row names none. */
const byOfRow = (row) =>
  (Array.isArray(row?.by) ? row.by : [])
    .filter((b) => b && typeof b.name === "string" && b.name)
    .map((b) => ({ name: b.name, cite: String(b.cite ?? "") }));

/**
 * What an attack names inside its target's Armor Class, or null: a reader is
 * installed, the context has a target actor, and the reader answers at least
 * one row. A row is a step with its figure, or a waived step (`waived: true`
 * and `by`, the abilities that waive it) with none. A reader that throws is
 * reported and the attack goes ahead unnamed.
 *
 * @param {{targetActor?: Actor|null, targetName?: string|null}} ctx
 * @returns {{target: string, rows: Array<{name: string, value?: number, waived?: boolean, by?: Array<{name: string, cite: string}>}>}|null}
 */
export function targetAcOf(ctx) {
  if (!targetAcReader || !ctx?.targetActor) return null;
  try {
    const read = targetAcReader(ctx.targetActor);
    const rows = (Array.isArray(read) ? read : [])
      .filter((r) => r && (r.waived === true || Number.isFinite(r.value)))
      .map((r) => (r.waived === true ? { name: String(r.name ?? ""), waived: true, by: byOfRow(r) } : { name: String(r.name ?? ""), value: r.value }));
    return rows.length ? { target: String(ctx.targetName ?? ""), rows } : null;
  } catch (error) {
    console.error(`${MODULE_ID} | the target's Armor Class could not be read for the card; the card names none`, error);
    return null;
  }
}

/**
 * What a card about to be created carries for its Armor Class line, or null:
 * the speaker's actor has an attack in flight that held rows (`byUuid`) and the
 * content is the system's attack card. Pure over what it is given.
 *
 * @param {{actorUuids?: string[], content?: string}} data  the uuids the speaker's actor may be held under, most exact first (`speakerActorUuids`), and the message's content
 * @param {Map<string, {target: string, rows: Array<{name: string, value: number}>}>} byUuid
 * @returns {{target: string, rows: Array<{name: string, value: number}>}|null}
 */
export function targetAcMatch({ actorUuids = [], content = "" } = {}, byUuid = targetAcInFlight) {
  if (typeof content !== "string" || !content.includes("attack-throw-card")) return null;
  const held = heldUnder(actorUuids, byUuid);
  return held ? { target: held.target, rows: held.rows.map((r) => ({ ...r, ...(r.by ? { by: r.by.map((b) => ({ ...b })) } : {}) })) } : null;
}

/** The attribute `name` of the first apply-damage button in a card's markup, or null. */
function applyAttribute(content, name) {
  const tag = /<button\b[^>]*data-action="applyDamage"[^>]*>/.exec(content)?.[0];
  return tag ? (new RegExp(`\\sdata-${name}="([^"]*)"`).exec(tag)?.[1] ?? null) : null;
}

/**
 * What a weapon attack card in flight carries for its Apply press, or null:
 * the speaker's actor has an attack in flight (`byUuid`), the content is the
 * system's attack card, and its apply button names a damage figure and a
 * target. Pure over what it is given; a card it cannot read whole is null, so
 * nothing is changed on it.
 *
 * @param {{actorUuids?: string[], content?: string}} data  the uuids the speaker's actor may be held under, most exact first (`speakerActorUuids`), and the message's content
 * @param {Map<string, {types: string[], extraordinary: boolean, silver: boolean}>} byUuid
 * @returns {{targetUuid: string, rolled: number, types: string[], extraordinary: boolean, silver: boolean}|null}
 */
export function attackApplyMatch({ actorUuids = [], content = "", rolls } = {}, byUuid = attackDamageInFlight) {
  if (typeof content !== "string" || !content.includes("attack-throw-card")) return null;
  const damage = heldUnder(actorUuids, byUuid);
  const targetUuid = applyAttribute(content, "target-uuid");
  const text = applyAttribute(content, "damage");
  const rolled = text === null || text.trim() === "" ? NaN : Number(text);
  if (!damage || !targetUuid || !Number.isFinite(rolled) || rolled < 0) return null;
  const dice = damageDiceOf(rolls);
  return {
    targetUuid, rolled, types: [...damage.types], extraordinary: damage.extraordinary, silver: damage.silver,
    ...(damage.gates ? { gates: damage.gates } : {}),
    ...(dice !== null ? { dice } : {}),
  };
}

/**
 * What the contributors add to the stamp of a hit.
 * @param {unknown} ctx
 * @param {unknown} kind
 * @param {object} hit  the stamp before them
 * @returns {Record<string, unknown>}
 */
function hitMarksOf(ctx, kind, hit) {
  if (ctx) Object.assign(ctx, { hit: { ...hit } });
  /** @type {unknown} */
  const pairs = ask("hitMarks", [ctx, kind], []);
  return Object.fromEntries(/** @type {[string, unknown][]} */ (pairs));
}

/**
 * Before a message is stored: the card of a carrier attack in flight loses its
 * Apply and is marked as a cast's; the card of any other attack in flight that
 * still has an Apply loses it, in the same update that stamps what lib's own
 * Apply (`attack-apply.mjs`) needs, so a card is never stripped without it.
 * Either card, with or without an Apply, also takes the stamp of what its
 * target's Armor Class holds (`TARGET_AC_FLAG`) when the attack held any, and
 * of the bars the attack told (`ATTACK_BARS_FLAG`).
 */
function onPreCreateMessage(message) {
  try {
    const actor = ChatMessage.getSpeakerActor(message?.speaker);
    const data = { actorUuids: speakerActorUuids(actor), content: message?.content, rolls: message?.rolls };
    const update = {};
    const info = carrierCardMatch(data, carrierInFlight);
    const apply = info ? null : attackApplyMatch(data, attackDamageInFlight);
    if (info) {
      update.content = stripApplyDamage(message.content);
      update[`flags.${MODULE_ID}.${MAGIC_ATTACK_FLAG}`] = { ...info };
    } else if (apply) {
      update.content = stripApplyDamage(message.content);
      update[`flags.${MODULE_ID}.${ATTACK_APPLY_FLAG}`] = apply;
    }
    const targetAc = targetAcMatch(data, targetAcInFlight);
    if (targetAc) update[`flags.${MODULE_ID}.${TARGET_AC_FLAG}`] = targetAc;
    const held = typeof data.content === "string" && data.content.includes("attack-throw-card") ? heldUnder(data.actorUuids, barsInFlight) : null;
    const made = held ? cardKindOf(data.content, (kind) => game.i18n.localize(`ACKS.throw.attackType.${kind}`)) : null;
    // A carrier's attack is read under its delivery kind, though its card says `magic`. A card whose kind cannot be read falls back on
    // the kind the attack asked for, and says so, rather than drop its bars unseen.
    const asked = ATTACK_KINDS.includes(held?.type) ? held.type : null;
    if (held && !made) console.warn(`${MODULE_ID} | an attack card's kind could not be read off its footer; its bars are told for ${asked ?? "no kind"}`);
    const bars = held ? cardBarsOf(held, made === MAGIC_ATTACK_TYPE ? (carrierOf(held.item)?.delivery ?? null) : (made ?? asked)) : null;
    if (bars) update[`flags.${MODULE_ID}.${ATTACK_BARS_FLAG}`] = bars;
    if (apply) Object.assign(apply, hitMarksOf(held, made ?? asked, apply));
    if (held && !info) Object.assign(update, cardFlagsOf(held, made ?? asked));
    if (Object.keys(update).length) message.updateSource(update);
  } catch (error) {
    console.error(`${MODULE_ID} | an attack card could not be marked; it keeps its apply button`, error);
  }
}

/**
 * Write core's label for the `magic` kind into the translations at core's own
 * key, unless the system already has one. The dialog and the card read it by
 * that key.
 */
function writeMagicLabel() {
  const i18n = game.i18n;
  if (!i18n?.translations || i18n.has?.(TYPE_LABEL_PATH)) return;
  const keys = TYPE_LABEL_PATH.split(".");
  let node = i18n.translations;
  for (const key of keys.slice(0, -1)) {
    if (node[key] === undefined) node[key] = {};
    if (node[key] === null || typeof node[key] !== "object") return;
    node = node[key];
  }
  node[keys.at(-1)] = i18n.localize("ACKS-LIB.attack.type.magic");
}

/**
 * The token an actor acts through: the one the actor is the synthetic actor of,
 * else its first of its active tokens on the scene in view (`getActiveTokens`
 * reads the canvas's own), else null. A sheet rolling for a world actor names no
 * token, so the scene's own is the best answer there is. The one reader of that
 * token: an attack's context and a cast's caster both ask it.
 */
export function actorToken(actor) {
  if (actor?.token) return actor.token;
  try {
    return actor?.getActiveTokens?.()?.[0]?.document ?? null;
  } catch {
    return null;
  }
}

/** The TokenDocument of the first token this user targets, which is the one the system attacks, or null. */
export function firstTargetDoc() {
  const targets = game.user?.targets ? Array.from(game.user.targets) : [];
  return targets[0]?.document ?? null;
}

/**
 * The context one attack carries. Built once per `makeAttackThrow` and handed
 * to every hook and contributor for that attack. `token` is the attacker's
 * TokenDocument, or null where none can be found.
 *
 * @param {Actor.Stored} actor
 * @param {object} options  `makeAttackThrow`'s own `{item, attackType, skipDialog}`,
 *   plus an optional `acksLib: {terms, damageTerms, damageMode, maneuver, elected}` a
 *   caller adds for this one attack: rows for the throw and the damage, the
 *   grip to open on, a manoeuvre declared with the attack, and the ids of the
 *   effects the attack takes (a caller that names them, even none, is not asked).
 *   The context's `elected` is that list as a Set, which a contributor's
 *   `prepare` may add to.
 */
export function attackContext(actor, options = {}) {
  const target = firstTargetDoc();
  const item = options.item ?? null;
  const own = options.acksLib ?? {};
  return {
    actor,
    token: actorToken(actor),
    item,
    weapon: item?.type === ITEM_TYPE.weapon ? item : null,
    target,
    targetActor: target?.actor ?? null,
    targetName: target?.name ?? null,
    type: options.attackType ?? (isSpellCarrier(item) ? MAGIC_ATTACK_TYPE : null),
    options,
    terms: rows(own.terms),
    damageTerms: rows(own.damageTerms),
    damageMode: own.damageMode ?? null,
    maneuver: own.maneuver ?? null,
    elected: new Set(own.elected),
  };
}

/** The key on an attack's context where `true` asks the wrapper to make the attack again at the user's current target. */
export const RETARGET_KEY = "retargetTo";

/** What an attack's context holds that was read from its target; a retarget drops each, so the next question reads the new target. */
const TARGET_READ = ["conditions", "conditionsTold", "rollMods", "rollModsTold", "directionPick", "directionFigures", "sideRead", "meleeShot", "hurts"];

/**
 * Point an attack's context at another target (a TokenDocument, or null): the
 * target's three fields are replaced and everything read from the old target
 * is dropped, so the conditions, roll modifiers, notices and direction read it
 * all again. The attack's own rows and choices stay.
 */
export function retargetContext(ctx, target) {
  for (const key of TARGET_READ) delete ctx[key];
  ctx.target = target ?? null;
  ctx.targetActor = target?.actor ?? null;
  ctx.targetName = target?.name ?? null;
  return ctx;
}

/**
 * MIXED wrapper around `AcksActor#makeAttackThrow`: refuses an attacker whose
 * attack throw is no number and rolls nothing; otherwise waits for the
 * contributors, asks each whether it refuses the attack (`refuses`), lets each
 * prepare it (a refusal or a decline cancels it, and nothing is rolled, asked
 * or posted), holds the context and fires the hooks. A dialog closed
 * with `RETARGET_KEY` set is opened again at the user's current target, on the
 * same context and with what the old target gave it dropped (`retargetContext`).
 */
async function onMakeAttackThrow(wrapped, options = {}) {
  const throwValue = this.system?.attack?.throw;
  if (typeof throwValue !== "number" || !Number.isFinite(throwValue)) {
    notifyGuidance("warn", game.i18n.format("ACKS-LIB.attack.noThrow", { name: this.name }));
    return null;
  }
  await contributorsReady({ actor: this, item: options.item ?? null });
  const ctx = attackContext(this, options);
  if (contributorsRefuse(ctx)) return null;
  if (!(await contributorsPrepare(ctx))) return null;
  try {
    Hooks.callAll(PRE_ATTACK_HOOK, this, ctx);
  } catch (error) {
    console.error(`${MODULE_ID} | a pre-attack listener failed; the attack rolls without it`, error);
  }
  const prior = inFlight.get(this) ?? null;
  inFlight.set(this, ctx);
  // A carrier's attack is marked for the card it will post (`onPreCreateMessage`).
  const carried = carrierOf(ctx.item);
  const priorCarried = carried ? (carrierInFlight.get(this.uuid) ?? null) : null;
  if (carried) carrierInFlight.set(this.uuid, { castId: carried.castId, rowKey: carried.rowKey, spellUuid: carried.spellUuid });
  // Any other attack is known by its weapon's damage, for the card's Apply press.
  const priorDamage = carried ? null : (attackDamageInFlight.get(this.uuid) ?? null);
  if (!carried) attackDamageInFlight.set(this.uuid, { ...attackDamageOf(ctx.item), gates: weaponGatesOf(ctx.item) });
  // What the target's Armor Class holds is read before the system rolls, for any attack, and stamped on its card.
  const priorTargetAc = targetAcInFlight.get(this.uuid) ?? null;
  const stampTargetAc = () => {
    const targetAc = targetAcOf(ctx);
    if (targetAc) targetAcInFlight.set(this.uuid, targetAc);
    else targetAcInFlight.delete(this.uuid);
  };
  const priorBars = barsInFlight.get(this.uuid) ?? null;
  barsInFlight.set(this.uuid, ctx);
  let outcome = null;
  try {
    // The system reads the user's targets as it starts, so a dialog the user retargeted
    // (`attack-retarget.mjs`) is closed and the system is asked again for the new one.
    for (;;) {
      stampTargetAc();
      outcome = await wrapped({ ...options, item: ctx.item, attackType: ctx.type ?? undefined });
      const again = ctx[RETARGET_KEY];
      delete ctx[RETARGET_KEY];
      if (outcome || !again) break;
      // No await between this read and the system's own, which is the first thing it does.
      retargetContext(ctx, firstTargetDoc());
    }
  } finally {
    releaseExtraordinary(ctx);
    if (inFlight.get(this) === ctx) {
      if (prior) inFlight.set(this, prior);
      else inFlight.delete(this);
    }
    if (carried) {
      if (priorCarried) carrierInFlight.set(this.uuid, priorCarried);
      else carrierInFlight.delete(this.uuid);
    } else if (priorDamage) {
      attackDamageInFlight.set(this.uuid, priorDamage);
    } else {
      attackDamageInFlight.delete(this.uuid);
    }
    if (priorTargetAc) targetAcInFlight.set(this.uuid, priorTargetAc);
    else targetAcInFlight.delete(this.uuid);
    if (barsInFlight.get(this.uuid) === ctx) {
      if (priorBars) barsInFlight.set(this.uuid, priorBars);
      else barsInFlight.delete(this.uuid);
    }
  }
  if (outcome) {
    try {
      Hooks.callAll(POST_ATTACK_HOOK, this, ctx, outcome);
    } catch (error) {
      console.error(`${MODULE_ID} | a post-attack listener failed`, error);
    }
  }
  return outcome;
}

/**
 * WRAPPER around a system actor model's `getAttackThrowModifiers`. A spell
 * carrier's attack is built from the system's rows for its delivery kind.
 */
function onActorAttackModifiers(wrapped, attackType) {
  const delivery = carrierAttack(attackInFlight(this?.parent), attackType)?.delivery ?? attackType;
  return attackThrowModifiersFor(this, attackType, wrapped(delivery) ?? []);
}

/** WRAPPER around a system actor model's `getDamageModifiers`. */
function onActorDamageModifiers(wrapped, attackType) {
  return damageModifiersFor(this, attackType, wrapped(attackType) ?? []);
}

/** WRAPPER around the weapon model's `getAttackTypes`; a carrier answers the one kind. */
function onWeaponAttackTypes(wrapped) {
  const own = wrapped() ?? [];
  if (isSpellCarrier(this.parent)) return [MAGIC_ATTACK_TYPE];
  return ask("attackTypesLast", [this.parent], ask("attackTypes", [this.parent], [...own]));
}

/** WRAPPER around the weapon model's `getDamageModes`; a carrier keeps the system's answer. */
function onWeaponDamageModes(wrapped, attackType) {
  const own = [...(wrapped(attackType) ?? [])];
  return isSpellCarrier(this.parent) ? own : ask("damageModes", [this.parent, attackType], own);
}

/** The weapons already reported as holding a damage that is not dice, by uuid and text. */
const reportedDamage = new Set();

/**
 * The mark a weapon's base damage held before an attack wrote its own, and the
 * attacks holding it, by the base damage. The last attack to finish restores it.
 */
const extraordinaryWas = new WeakMap();

/**
 * Write the weapon's extraordinary mark for the attack in flight. The system's
 * builder reads `damage.base.extraordinary` straight after `getDamageFormula`,
 * for the damage roll's spec, and the card and the dialog's preview read the
 * icons derived from it, so the mark is set on the prepared base damage while
 * the attack runs and `releaseExtraordinary` puts it back. The answer is asked
 * of the contributors on every build (the dialog builds again when the kind of
 * attack changes), from the mark the weapon held before the attack, and it is
 * also written to the attack's Apply stamp. Only the attack's own weapon is
 * marked, never a carrier, and never with no attack in flight, so a sheet
 * drawing its attack boxes keeps the system's answer.
 *
 * @param {Item} weapon  the weapon whose damage is being read
 */
function markExtraordinary(weapon) {
  const ctx = attackInFlight(weapon?.parent);
  const base = weapon?.system?.damage?.base;
  if (!ctx || !base || ctx.weapon !== weapon || isSpellCarrier(weapon)) return;
  const held = extraordinaryWas.get(base);
  const source = held ? held.was : base.extraordinary === true;
  const answer = ask("extraordinary", [ctx, ctx.type], source) === true;
  const stamp = attackDamageInFlight.get(weapon.parent.uuid);
  if (stamp) stamp.extraordinary = answer;
  if (!held && answer === source) return;
  const entry = held ?? { was: source, attacks: new Set() };
  extraordinaryWas.set(base, entry);
  entry.attacks.add(ctx);
  (ctx.extraordinaryBases ??= new Set()).add(base);
  if (base.extraordinary !== answer) {
    base.extraordinary = answer;
    base.prepareDerivedData?.();
  }
}

/** Give back the marks an attack wrote: a base damage returns to what it held once no attack in flight holds it. */
function releaseExtraordinary(ctx) {
  for (const base of ctx.extraordinaryBases ?? []) {
    const entry = extraordinaryWas.get(base);
    if (!entry) continue;
    entry.attacks.delete(ctx);
    if (entry.attacks.size) continue;
    extraordinaryWas.delete(base);
    if (base.extraordinary !== entry.was) {
      base.extraordinary = entry.was;
      base.prepareDerivedData?.();
    }
  }
  delete ctx.extraordinaryBases;
}

/**
 * WRAPPER around the weapon model's `getDamageFormula`, whose only caller is
 * the system's attack-throw builder. It also writes the weapon's extraordinary
 * mark for the attack (`markExtraordinary`), a question that cannot wait: the
 * builder reads the mark two lines after this returns. A formula that does not
 * parse, or that divides by dice, is answered as none, so the attack rolls no damage: the system parses
 * it only on a hit, and its throw there escapes every sheet's click handler, so
 * the hit would post no card at all. The Judge is told once per weapon and text.
 */
function onWeaponDamageFormula(wrapped, mode) {
  try {
    markExtraordinary(this.parent);
  } catch (error) {
    console.error(`${MODULE_ID} | the extraordinary mark of an attack could not be written; the card keeps the weapon's own`, error);
  }
  const own = wrapped(mode) ?? "";
  const formula = isSpellCarrier(this.parent) ? own : ask("damageFormula", [this.parent, mode], own);
  if (typeof formula !== "string" || !formula.trim() || (globalThis.Roll?.validate?.(formula) !== false && !dividesByDice(formula))) return formula;
  const item = this.parent;
  const key = `${item?.uuid}|${formula}`;
  if (!reportedDamage.has(key)) {
    reportedDamage.add(key);
    notifyFault("warn", game.i18n.format("ACKS-LIB.attack.badDamage", { item: item?.name ?? "", formula }));
  }
  return "";
}

/** Register one wrapper, naming what is lost when the target is absent; a wrapper that may skip `wrapped` is `"MIXED"`. */
function wrap(path, wrapper, type = "WRAPPER") {
  try {
    const target = path.split(".").reduce((o, k) => o?.[k], globalThis);
    if (typeof target !== "function") {
      console.warn(`${MODULE_ID} | ${path} not found; the attack seam does not reach it.`);
      return false;
    }
    libWrapper.register(MODULE_ID, path, wrapper, type);
    return true;
  } catch (error) {
    console.error(`${MODULE_ID} | could not wrap ${path}; the attack seam does not reach it`, error);
    return false;
  }
}

/**
 * Install the seam. At `ready`: the system's actor class and data models are
 * final there. The module's own creature models (animal, group, template)
 * answer through `attackThrowModifiersFor` / `damageModifiersFor` directly
 * and need no wrapper.
 */
export function installAttackThrowPatch() {
  if (game.system?.id !== "acks") return false;
  if (!globalThis.libWrapper?.register) {
    console.error(`${MODULE_ID} | libWrapper is not active; the attack seam is not installed.`);
    return false;
  }
  const ok = wrap("CONFIG.Actor.documentClass.prototype.makeAttackThrow", onMakeAttackThrow, "MIXED");
  for (const type of Object.keys(CONFIG.Actor.dataModels ?? {})) {
    if (type.includes(".")) continue; // a module sub-type answers for itself
    wrap(`CONFIG.Actor.dataModels.${type}.prototype.getAttackThrowModifiers`, onActorAttackModifiers);
    wrap(`CONFIG.Actor.dataModels.${type}.prototype.getDamageModifiers`, onActorDamageModifiers);
  }
  wrap(`CONFIG.Item.dataModels.${ITEM_TYPE.weapon}.prototype.getAttackTypes`, onWeaponAttackTypes);
  wrap(`CONFIG.Item.dataModels.${ITEM_TYPE.weapon}.prototype.getDamageModes`, onWeaponDamageModes);
  wrap(`CONFIG.Item.dataModels.${ITEM_TYPE.weapon}.prototype.getDamageFormula`, onWeaponDamageFormula);
  // The card of a carrier's attack loses its Apply before it is stored, and core gets a label for the kind.
  globalThis.Hooks?.on?.("preCreateChatMessage", onPreCreateMessage);
  writeMagicLabel();
  return ok;
}
