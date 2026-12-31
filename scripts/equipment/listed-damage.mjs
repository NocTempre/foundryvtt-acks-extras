// @ts-check
/* global Hooks, game */
/**
 * A damage written as a book lists it, made into what it says. On a weapon the
 * second die is the one for both hands (RR ch. 4, weapon table). On a creature
 * each is an attack of its own (MM p. 12, "Damage"), so each becomes
 * an attack beside the first. A write on any sheet, a drop and an old weapon's
 * next attack all pass here.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { DAMAGE_FIELD } from "./damage-blank.mjs";
import { weaponIdentity } from "./profiles.mjs";
import { automated, automationOn } from "../lib/automations.mjs";
import { listedDamage } from "../lib/dice-parts.mjs";
import { isNaturalWeapon } from "../lib/item-model.mjs";
import { foldName } from "../lib/name-match.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { addAttackContributor } from "../lib/patches/attack-throw.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE, NATURAL_WEAPONS, WIELDED_WEAPON } from "../lib/vocab.mjs";
import { hasWeaponRows } from "../lib/weapons.mjs";
import { naturalTypeOf } from "../monsters/natural-weapons.mjs";

const loc = makeLoc(LANG);

/** The two-handed damage formula's document field. */
const BOTH_FIELD = "system.damage.alternate.formula";

/** @typedef {{name: string, damage: string}} Listed */
/** @typedef {{name: string, system: {damage: {base: {formula: string, types?: string[]}}}, flags?: Record<string, Record<string, unknown>>, _id?: string}} WeaponData */
/** @typedef {{id: string | null, uuid: string, name: string, type: string, isOwner: boolean, system: {damage?: {base?: {formula?: string}, alternate?: {formula?: string}}}, collection?: {get: (id: string) => Weapon | undefined}, parent?: {type: string, documentName: string, createEmbeddedDocuments: (kind: string, data: object[]) => Promise<unknown>} | null, toObject: () => WeaponData, update: (patch: object) => Promise<unknown>, updateSource: (patch: object) => unknown}} Weapon */

/**
 * The attacks a name lists itself, each with its count ("2 claws/bite").
 * @param {string} name
 */
const saidIn = (name) => name.split(/[/,]/u).map((part) => {
  const words = part.trim();
  const count = /^\d{1,2}(?=\s)/u.exec(words)?.[0] ?? "";
  const what = words.slice(count.length).trim();
  return { count: Number(count || 1), what: what.charAt(0).toUpperCase() + what.slice(1) };
});

/**
 * An attack for each damage, named as the name lists them, else by the one name, numbered from the second. A name that
 * lists as many kinds as there are damages gives each kind its damage, as often as it counts.
 * @param {string} name
 * @param {string[]} damages
 * @returns {Listed[]}
 */
export function listedAttacks(name, damages) {
  const said = saidIn(name);
  const whole = said.reduce((sum, { count }) => sum + count, 0);
  const byKind = said.length === damages.length && said.length > 1;
  const names = byKind || whole === damages.length ? said.flatMap(({ count, what }) => Array.from({ length: count }, () => what)) : damages.map(() => name);
  const dealt = byKind ? said.flatMap(({ count }, i) => Array.from({ length: count }, () => damages[i] ?? "")) : damages;
  return dealt.map((damage, i) => {
    const own = names[i] ?? name;
    const nth = names.slice(0, i).filter((other) => other === own).length;
    return { name: nth ? `${own} ${nth + 1}` : own, damage };
  });
}

/** @type {(name: string) => string|undefined} The natural weapon a name opens with. */
const naturalIn = (name) => Object.keys(NATURAL_WEAPONS).find((key) => key !== WIELDED_WEAPON && foldName(name).startsWith(key));

/**
 * Whether a list of damages on a weapon is one hand and both hands, not one attack each. A creature's strike is a weapon
 * only by a row's whole name, or, with no rows imported, by a name that says no natural attack.
 * @param {Weapon} item
 * @param {string[]} damages
 * @returns {boolean}
 */
function isByHands(item, damages) {
  const [first, ...more] = saidIn(item.name);
  if (damages.length !== 2 || damages[0] === damages[1] || more.length || (first?.count ?? 1) > 1 || isNaturalWeapon(item)) return false;
  if (!isNaturalWeapon(item, { ownerType: item.parent?.type ?? null })) return item.parent != null || !naturalIn(item.name);
  const { key, source } = weaponIdentity(item);
  return hasWeaponRows() ? Boolean(key) && source !== "loose" : !naturalIn(item.name);
}

/**
 * The natural weapon a name says, with its damage type, over what the attack it is split from states.
 * @param {WeaponData} data
 * @param {Listed} attack
 * @returns {WeaponData}
 */
function attackData(data, { name, damage }) {
  const { _id, ...rest } = data;
  const mark = data.flags?.[MODULE_ID]?.["naturalWeapon"];
  const said = name === data.name || mark === WIELDED_WEAPON ? undefined : naturalIn(name);
  const type = said && said !== mark ? naturalTypeOf(said) : null;
  const base = { ...rest.system.damage.base, formula: damage, ...(type ? { types: [type] } : {}) };
  return {
    ...rest, name,
    system: { ...rest.system, damage: { ...rest.system.damage, base } },
    flags: { ...rest.flags, ...(said ? { [MODULE_ID]: { ...rest.flags?.[MODULE_ID], naturalWeapon: said } } : {}) },
  };
}

/**
 * Write a weapon's listed damage out: the die of each hand, or an attack for each.
 * @param {Weapon} item
 * @param {string[]} damages
 */
async function writeOut(item, damages) {
  if (isByHands(item, damages)) {
    await item.update({ [DAMAGE_FIELD]: damages[0], [BOTH_FIELD]: damages[1] });
    return;
  }
  const bearer = item.parent;
  if (bearer?.documentName !== "Actor") return;
  const { name } = item;
  const data = item.toObject();
  const [first, ...others] = listedAttacks(name, damages).map((attack) => attackData(data, attack));
  // The others first: were the second write lost, the list would still stand to be read again.
  await bearer.createEmbeddedDocuments("Item", others);
  await item.update(/** @type {WeaponData} */ (first));
  notifyGuidance("info", loc("listedDamage.split", { name, count: others.length + 1 }));
}

/** @type {Map<string, Promise<void>>} The weapons being written out, so an attack pressed meanwhile waits instead of writing them twice. */
const writing = new Map();

/** @type {(item: Weapon) => string[]|null} The damages a weapon's own damage lists, or null. A list in the box for both hands is never split: every attack made would carry it on. */
const damagesOf = ({ type, system: { damage } }) => (type === ITEM_TYPE.weapon ? listedDamage(damage?.base?.formula) : null);

/**
 * Make a weapon whose damage lists several say each on its own. A copy that is
 * stored nowhere takes the first, and the second for both hands. Nothing is written with the switch off,
 * nor for an attack that names no weapon.
 * @param {Weapon|null} item
 */
export async function settleListedDamage(item) {
  if (!item || !automationOn("automateListedDamage")) return;
  const live = item.id ? item.collection?.get(item.id) : undefined;
  const damages = live && damagesOf(live);
  if (live?.isOwner && damages) {
    const running = writing.get(live.uuid) ?? writeOut(live, damages).finally(() => writing.delete(live.uuid));
    writing.set(live.uuid, running);
    await running;
  }
  const left = item === live ? null : damagesOf(item);
  if (left) item.updateSource({ [DAMAGE_FIELD]: left[0], ...(left.length === 2 ? { [BOTH_FIELD]: left[1] } : {}) });
}

/** The contributor that settles a weapon stored with a list before its attack. */
const listedDamageContributor = Object.freeze({
  prepare: async (/** @type {{weapon: Weapon|null}} */ { weapon }) => {
    await settleListedDamage(weapon);
    return true;
  },
});

/** Settle a weapon whenever this seat makes, writes or attacks with one. */
export function registerListedDamage() {
  const failed = (/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | writing a listed damage out failed`, error);
  };
  /** @type {(item: unknown, userId: string) => void} */
  const settle = (item, userId) => {
    if (userId === game.user.id) settleListedDamage(/** @type {Weapon} */ (item)).catch(failed);
  };
  Hooks.on("createItem", automated("automateListedDamage", (/** @type {unknown} */ item, /** @type {unknown} */ _options, /** @type {string} */ userId) => {
    settle(item, userId);
  }));
  Hooks.on("updateItem", automated("automateListedDamage", (/** @type {unknown} */ item, /** @type {unknown} */ _changes, /** @type {unknown} */ _options, /** @type {string} */ userId) => {
    settle(item, userId);
  }));
  addAttackContributor(listedDamageContributor, "automateListedDamage");
}
