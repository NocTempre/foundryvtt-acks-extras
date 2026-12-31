// @ts-check
/* global fromUuid */
/**
 * The first attack with a strike whose damage is that of whatever is wielded
 * (`wieldedNamed`): a window offers the ordinary weapons, and the strike becomes
 * the one picked, a weapon like any other on the creature. The damage stands in
 * a field beside it, typed by hand where no weapon is imported. One answer arms
 * the creature's fellows on the map as well. A write goes to each token's own
 * strike, never to the creature they share: an attack from that creature's own
 * sheet is made with a copy, which keeps nothing.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { damageAnswer, DAMAGE_FIELD } from "./damage-blank.mjs";
import { classifyWeapon } from "./profiles.mjs";
import { isMintedWeapon } from "./weapon-rows.mjs";
import { fightOf } from "../lib/actor-read.mjs";
import { libraryCopyOf } from "../lib/doc-copy.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { drawSocket, socketView } from "../lib/document-socket.mjs";
import { signed } from "../lib/frame-model.mjs";
import { isMagical } from "../lib/item-model.mjs";
import { cookbookId } from "../lib/library.mjs";
import { libraryChoices } from "../lib/library-choices.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { wieldedNamed } from "../lib/placed-values.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { askBoard } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE, WIELDED_WEAPON } from "../lib/vocab.mjs";

const WIELDED_PREFIX = `${LANG}.wieldedPrompt`;
const loc = makeLoc(WIELDED_PREFIX);

/** @typedef {{damage: {base: {formula: string, extraordinary?: boolean}, alternate?: {formula: string}}, bonus: {attack: number, damage: number}, counter?: object, equipped?: boolean, getAttackTypes?: () => string[]}} WeaponSystem */
/** @typedef {{id: string | null, name: string, type: string, img: string | null, system: WeaponSystem, flags?: Record<string, Record<string, unknown>>, isOwner: boolean, clone: (patch: object, options: {keepId: boolean}) => Weapon, collection?: {get: (id: string) => Weapon | undefined}, toObject: () => WeaponData, update: (patch: object) => Promise<unknown>, updateSource: (patch: object) => unknown}} Weapon */
/** @typedef {{name: string, img: string | null, system: WeaponSystem, flags: Record<string, Record<string, unknown>>}} WeaponData */
/** @typedef {{id: string, actorId: string | null, actorLink: boolean, actor: {items: Iterable<Weapon>} | null, parent: {tokens: Iterable<Token>} | null}} Token */
/** @typedef {{actor: {name: string, system?: {damage?: {mod?: Record<string, number>}}, isToken?: boolean, prototypeToken?: {actorLink: boolean}, items?: {get: (id: string) => Weapon | undefined}}, token: Token | null, item?: Weapon | null, weapon: Weapon, type: string | null}} AttackCtx */
/** @typedef {{uuid: string, formula: string, all: boolean}} Answer */

/**
 * How many times over a damage takes the dice of whatever is wielded: 1 as the weapon has them, 0 where it states its own.
 * @param {string} formula
 * @returns {number}
 */
function timesOf(formula) {
  const { dealt = "", times = "1" } = /^(?<dealt>[^×x*]*)(?:[×x*]\s*(?<times>\d+)\s*)?$/u.exec(formula)?.groups ?? {};
  return wieldedNamed(dealt.trim()) ? Number(times) : 0;
}

/**
 * A formula with each of its dice thrown so many times over; a figure added to them stays as it is.
 * @param {string} formula
 * @param {number} times
 * @returns {string}
 */
const diceTimes = (formula, times) => (times > 1 ? formula.replaceAll(/\d*d(?=\d)/giu, (die) => `${(Number.parseInt(die, 10) || 1) * times}d`) : formula);

/**
 * Which of a creature's routines a strike belongs to: two may hold a strike of one name.
 * @param {{flags?: Record<string, Record<string, unknown>>}} strike
 * @returns {number}
 */
const routineOf = (strike) => Number(strike.flags?.[MODULE_ID]?.["attackMode"] ?? 0);

/**
 * Whether a weapon's damage is that of whatever its bearer wields.
 * @param {Weapon | null | undefined} weapon
 * @returns {boolean}
 */
export const isWieldedStrike = (weapon) => weapon?.type === ITEM_TYPE.weapon && timesOf(weapon.system.damage.base.formula) > 0;

/**
 * Whether the window's list offers a row: a weapon of the imported lists, or an ordinary one the Judge made in the world.
 * @param {import("../lib/library.mjs").MatchRow} row
 * @returns {boolean}
 */
export const isOrdinaryWeapon = (row) => isMintedWeapon(row)
  || (row.type === ITEM_TYPE.weapon && !cookbookId(row) && !isMagical(row) && (row.uuid ?? "").startsWith("Item."));

/**
 * The same strike on the attacker's fellows: the other unlinked tokens of its creature, in its fight or, out of
 * one, on its map.
 * @param {Token | null} token
 * @param {{name: string, flags?: WeaponData["flags"]}} strike
 * @param {boolean} [whole] count the token's own too, where the creature they share attacks
 * @returns {Weapon[]}
 */
export function fellowStrikes(token, strike, whole = false) {
  if (!token || token.actorLink) return [];
  const fight = /** @type {{combat: {combatants: Iterable<{token: Token | null}>}} | null} */ (/** @type {unknown} */ (fightOf(/** @type {never} */ (token))));
  const near = fight ? [...fight.combat.combatants].flatMap((fighter) => fighter.token ?? []) : [...token.parent?.tokens ?? []];
  const fellows = new Map(near.filter((other) => (whole || other.id !== token.id) && other.actorId === token.actorId && !other.actorLink).map((other) => [other.id, other]));
  return [...fellows.values()].flatMap((other) => [...other.actor?.items ?? []].filter((item) => item.isOwner && item.name === strike.name && routineOf(item) === routineOf(strike) && isWieldedStrike(item)));
}

/**
 * What a strike is written with to become the weapon picked: its name, picture and fields, with the strike's own
 * uses, hand and adjustments kept, and its damage extraordinary where either's is. With no weapon picked, the damage alone.
 * @param {WeaponData | null} picked a copy the caller gives away
 * @param {WeaponData} strike
 * @param {string} formula
 * @returns {Record<string, unknown>}
 */
export function armedPatch(picked, strike, formula) {
  if (!picked) return { [DAMAGE_FIELD]: formula };
  const { name, img, system, flags } = /** @type {WeaponData} */ (/** @type {unknown} */ (libraryCopyOf(/** @type {never} */ (picked))));
  const { counter, equipped, bonus, damage } = strike.system;
  const times = timesOf(damage.base.formula);
  // The die in both hands, where the weapon has one: what the system fills an unstated one with is none.
  const both = times > 1 ? /** @type {string | null} */ (classifyWeapon(picked).damage2h) : null;
  const base = { ...system.damage.base, formula, extraordinary: system.damage.base.extraordinary === true || damage.base.extraordinary === true };
  const inHands = both ? { alternate: { ...system.damage.alternate, formula: diceTimes(both, times) } } : {};
  return {
    name, img,
    system: {
      ...system, counter, equipped, damage: { ...system.damage, ...inHands, base },
      bonus: { attack: system.bonus.attack + bonus.attack, damage: system.bonus.damage + bonus.damage },
    },
    flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], naturalWeapon: WIELDED_WEAPON } },
  };
}

/**
 * What the damage field says of itself: the creature's own multiple, which the figure filled in holds, and its own adjustment, which it does not.
 * @param {AttackCtx} ctx
 * @param {WeaponData} own the strike as it stood
 * @returns {string}
 */
function damageHint({ actor, type }, { system }) {
  const times = timesOf(system.damage.base.formula);
  const added = (actor.system?.damage?.mod?.[type === "missile" ? "missile" : "melee"] ?? 0) + system.bonus.damage;
  return [loc("damageHint"), times > 1 ? loc("times", { times }) : "", added ? loc("added", { added: signed(added) }) : ""].filter(Boolean).join(" ");
}

/**
 * Ask what the strike is made with.
 * @param {AttackCtx} ctx
 * @param {WeaponData} own the strike as it stood
 * @param {number} count how many one answer can arm, the attacker with them, 0 where it has no fellows
 * @param {Answer} opened what the window opens on
 * @returns {Promise<Answer | null>} null where it was closed
 */
function askWielded(ctx, own, count, opened) {
  let { uuid } = opened;
  const draw = async (/** @type {HTMLElement} */ root) => {
    const box = /** @type {HTMLElement | null} */ (root.querySelector("[data-wielded]"));
    if (!box) return;
    await drawSocket(box, socketView({ key: "wielded", legend: loc("weapon"), icon: "fa-hand-fist", hint: loc("drop"), uuid, listed: true }), {
      takes: (doc) => doc.documentName === "Item" && "type" in doc && doc.type === ITEM_TYPE.weapon, refusal: loc("drop"),
      choices: () => libraryChoices("Item", isOrdinaryWeapon),
      write: async (to) => {
        uuid = to;
        const held = /** @type {Weapon | null} */ (/** @type {unknown} */ (to ? await fromUuid(/** @type {`Item.${string}`} */ (to)) : null));
        const field = /** @type {HTMLInputElement | null} */ (root.querySelector('input[name="formula"]'));
        // Taken out again, a weapon leaves the damage as it stands.
        if (field && to) field.value = diceTimes(held?.system.damage.base.formula ?? "", timesOf(own.system.damage.base.formula));
        await draw(root);
      },
    });
  };
  return askBoard({
    title: loc("title", { name: ctx.actor.name }), cancel: true,
    once: { icon: "fa-solid fa-hand-fist", label: loc("go"), class: "acks-btn" },
    content: [
      "<div data-wielded></div>",
      fieldHtml({ name: "formula", kind: "text", label: loc("damage"), value: opened.formula, hint: damageHint(ctx, own) }),
      count ? fieldHtml({ name: "all", kind: "checkbox", label: loc("all", { count }), value: opened.all }) : "",
    ].join(""),
    read: (valueOf) => ({ uuid, formula: valueOf("formula") ?? "", all: valueOf("all") === "1" }),
    render: (_event, { element }) => {
      draw(element).catch(console.error);
    },
  });
}

/**
 * Arm the attacker's strike and answer the one the attack rolls: the stored one as its write left it, which a
 * token may hold as a new document, or the copy an attack rolls in its place.
 * @param {AttackCtx} ctx
 * @param {boolean} shared whether the attacker is the creature its tokens share, whose strike is left as it was
 * @param {Record<string, unknown>} patch
 * @returns {Promise<Weapon>}
 */
async function armAttacker({ actor, weapon }, shared, patch) {
  if (shared) {
    const copy = weapon.clone({}, { keepId: true });
    copy.updateSource(patch);
    return copy;
  }
  const { id } = weapon;
  const live = id ? weapon.collection?.get(id) : null;
  if (live) await live.update(patch);
  if (id && live === weapon) return actor.items?.get(id) ?? weapon;
  weapon.updateSource(patch);
  return weapon;
}

/**
 * Have a strike made with whatever is wielded armed before its attack is built.
 * @param {AttackCtx} ctx
 * @returns {Promise<boolean>} false, cancelling the attack, where the window was closed
 */
export async function prepareWieldedStrike(ctx) {
  const strike = ctx.weapon;
  const shared = !ctx.actor.isToken && (ctx.token ?? ctx.actor.prototypeToken)?.actorLink === false;
  // Read once: another window may arm this strike while this one is open, and what it wrote is not the creature's own.
  const own = strike.toObject();
  const fellows = () => fellowStrikes(ctx.token, own, shared);
  const others = fellows().length;
  /** @type {Answer} */
  let opened = { uuid: "", formula: "", all: true };
  for (;;) {
    const said = await askWielded(ctx, own, others && others + (shared ? 0 : 1), opened);
    if (!said) return false;
    const formula = damageAnswer(said.formula, throwsAsDamage);
    if (formula) {
      const picked = /** @type {Weapon | null} */ (/** @type {unknown} */ (said.uuid ? await fromUuid(/** @type {`Item.${string}`} */ (said.uuid)) : null));
      const patchFor = (/** @type {WeaponData} */ data) => armedPatch(picked?.toObject() ?? null, data, formula);
      const armed = await armAttacker(ctx, shared, patchFor(own));
      Object.assign(ctx, { weapon: armed, item: armed });
      const done = await Promise.allSettled(said.all ? fellows().map((item) => item.update(patchFor(item.toObject()))) : []);
      for (const result of done) if (result.status === "rejected") console.error(`${MODULE_ID} | a fellow could not be armed`, result.reason);
      const kinds = armed.system.getAttackTypes?.() ?? [];
      if (ctx.type && kinds[0] && !kinds.includes(ctx.type)) ctx.type = kinds[0];
      return true;
    }
    notifyGuidance("warn", loc("invalid"));
    opened = said;
  }
}
