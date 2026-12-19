// @ts-check
/* global game, CONFIG */
/**
 * Damage typing for weapons, and the attack options an actor actually has.
 *
 * A core weapon Item types its base damage itself (`system.damage.base.types`,
 * a set the sheet edits, and `system.damage.base.extraordinary`), and core's
 * attack roll reads those fields. They are the only source of a weapon's
 * damage type: the roll, core's card icons and the defence stage read them, so
 * every surface here shows the type the roll carries. A weapon whose set is
 * empty is untyped (`null`), and the UI shows a neutral icon and a blank label
 * rather than a type the roll would not deal. A write goes to the same fields.
 * See docs/lib/DECISIONS.md, "A weapon's damage type is core's alone".
 */
import { MODULE_ID } from "./constants.mjs";
import { getPath } from "./dotted-path.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { locOr } from "./util.mjs";
import { DAMAGE_TYPES, ITEM_TYPE } from "./vocab.mjs";
import { referredName } from "./item-model.mjs";

/** @typedef {{mode: string, formula: string}} HeldGrip */
/** @typedef {{heldGrip?: (actor: unknown, item: unknown, attackType: string) => HeldGrip | null | undefined, heldDieTip?: (held: HeldGrip) => string}} EquipmentApi */
/**
 * @typedef {object} AttackOption
 * @property {string} key
 * @property {string} label
 * @property {"melee" | "missile"} type
 * @property {string | null} itemId
 * @property {string | null} damageType
 * @property {string} icon
 * @property {string} damage
 * @property {number} at
 * @property {string} [heldDamage]
 * @property {string} [damageMode]
 * @property {string} [dmgTip]
 */

/** Neutral icon when the type is genuinely unknown — never a guessed type. */
export const UNTYPED_ICON = "fas fa-circle-dot";

/**
 * Whether the value is one of the vocabulary's damage keys.
 * @param {unknown} key
 * @returns {key is keyof typeof DAMAGE_TYPES}
 */
const isDamageKey = (key) => typeof key === "string" && Object.hasOwn(DAMAGE_TYPES, key);

/** @returns {{modules?: typeof game.modules} | undefined} the game, where it exists */
const gameNow = () => (typeof game === "undefined" ? undefined : game);

/**
 * The icon classes for a damage type key: the system's own symbol-font class
 * (`acks-icon acks-icon-<key>`, the key in kebab-case, `varies` being the
 * system's `variesByWeapon`), the one core draws on its weapon cards. The
 * system's stylesheet defines the class unscoped. A key the vocabulary does not
 * hold, or none, answers `UNTYPED_ICON`. An `.acks-ui` surface draws the design
 * system's glyph instead — see `DAMAGE_GLYPHS` below.
 * @param {string | null | undefined} key
 * @returns {string}
 */
export function damageTypeIcon(key) {
  if (!key || !Object.hasOwn(DAMAGE_TYPES, key)) return UNTYPED_ICON;
  const core = key === "varies" ? CORE_VARIES : key;
  return `acks-icon acks-icon-${core.replaceAll(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`)}`;
}

/**
 * The vocabulary's damage keys as the design system's glyph font names them
 * (`vendor/acks-design/glyphs.css`, `data-acks-dmg`). The font's letters are
 * case-sensitive selectors, so the mapping is explicit — never a lowercased
 * key passed through, which renders a different valid icon rather than
 * failing.
 * @type {Readonly<Partial<Record<string, string>>>}
 */
export const DAMAGE_GLYPHS = Object.freeze({
  acidic: "acid",
  arcane: "magic",
  bludgeoning: "bludgeoning",
  cold: "cold",
  electrical: "electricity",
  fire: "fire",
  luminous: "life",
  necrotic: "necrotic",
  piercing: "piercing",
  poisonous: "poison",
  seismic: "sonic",
  slashing: "slashing",
  varies: "weapon",
});

/**
 * The glyph name for an item's damage type, or null when untyped.
 * @param {unknown} item
 * @returns {string | null}
 */
export function damageGlyphOf(item) {
  const key = damageTypeOf(item);
  return key === null ? null : (DAMAGE_GLYPHS[key] ?? null);
}

/**
 * Whether the value carries the equipment feature's optional grip functions.
 * @param {unknown} api
 * @returns {api is EquipmentApi}
 */
const isEquipmentApi = (api) => isRecord(api) && ["heldGrip", "heldDieTip"].every((k) => api[k] === undefined || typeof api[k] === "function");

/**
 * The equipment feature's API, once it has attached itself.
 * @returns {EquipmentApi | null}
 */
function equipmentApi() {
  /** @type {unknown[]} */
  const holders = [globalThis.acksExtras, getPath(gameNow()?.modules?.get(MODULE_ID), "api")];
  for (const holder of holders) {
    const api = isRecord(holder) ? holder["equipment"] : undefined;
    if (isEquipmentApi(api)) return api;
  }
  return null;
}

/** The system's key for a weapon whose damage type is the weapon's own; the vocabulary spells it `varies`. */
const CORE_VARIES = "variesByWeapon";

/**
 * The type a weapon's own base damage states, or null. A weapon typed with
 * several keeps its first named one; a weapon typed only as varying is
 * `varies`.
 * @param {unknown} item
 * @returns {string | null}
 */
export function ownDamageType(item) {
  const types = getPath(item, "system.damage.base.types");
  /** @type {unknown[]} */
  const list = Array.isArray(types) || types instanceof Set ? Array.from(types) : [];
  const first = list.find((t) => t !== CORE_VARIES) ?? list[0] ?? null;
  const key = first === CORE_VARIES ? "varies" : first;
  return isDamageKey(key) ? key : null;
}

/**
 * The member of a value that is an object or a class, or undefined.
 * @param {unknown} holder
 * @param {string} name
 * @returns {unknown}
 */
function memberOf(holder, name) {
  if (holder === null || (typeof holder !== "object" && typeof holder !== "function")) return undefined;
  /** @type {unknown} */
  const member = Reflect.get(holder, name);
  return member;
}

/**
 * The weapon schema's own choices for a damage type key, as the system lists
 * them, or null where no schema answers (offline).
 * @returns {unknown}
 */
function weaponTypeChoices() {
  try {
    const schema = memberOf(memberOf(CONFIG.Item.dataModels, "weapon"), "schema");
    const getField = memberOf(schema, "getField");
    /** @type {unknown} */
    const field = typeof getField === "function" ? Reflect.apply(getField, schema, ["damage.base.types"]) : undefined;
    const element = memberOf(field, "element");
    const choices = memberOf(element, "choices");
    /** @type {unknown} */
    const listed = typeof choices === "function" ? Reflect.apply(choices, undefined, []) : choices;
    return listed ?? null;
  } catch {
    return null;
  }
}

/**
 * The system's key for a module damage-type key, or null when the system does
 * not accept it. Read from the weapon schema's own choices, so an unknown key
 * never refuses a whole item; with no schema to ask (offline), the module's
 * vocabulary answers. `varies` is the system's `variesByWeapon`.
 * @param {unknown} key
 * @returns {string | null}
 */
export function coreDamageKey(key) {
  if (typeof key !== "string" || !key) return null;
  const core = key === "varies" ? CORE_VARIES : key;
  const choices = weaponTypeChoices();
  if (!choices) return core === CORE_VARIES || Object.hasOwn(DAMAGE_TYPES, core) ? core : null;
  const listed = Array.isArray(choices) ? choices.includes(core) : isRecord(choices) && core in choices;
  return listed ? core : null;
}

/**
 * A weapon's `system.damage` in the system's shape: the printed die as the
 * base formula, the damage-type key as the base type where the system knows
 * the key, and the extraordinary mark where it is true. An unset mark writes
 * nothing, which the system reads as mundane.
 * @param {string | null | undefined} formula
 * @param {string | null} [typeKey]
 * @param {boolean} [extraordinary]
 * @returns {{base: {formula: string, types?: string[], extraordinary?: boolean}}}
 */
export function weaponBaseDamage(formula, typeKey = null, extraordinary = false) {
  /** @type {{formula: string, types?: string[], extraordinary?: boolean}} */
  const base = { formula: formula ?? "" };
  const key = coreDamageKey(typeKey);
  if (key) base.types = [key];
  if (extraordinary) base.extraordinary = true;
  return { base };
}

/**
 * Does the weapon's own base damage carry the extraordinary mark? Only the system's field answers.
 * @param {unknown} item
 * @returns {boolean}
 */
export const extraordinaryOf = (item) => getPath(item, "system.damage.base.extraordinary") === true;

/**
 * Is the weapon silver? Only the system's `system.special.silver` answers, and
 * it is the one silver a weapon has for every reader: the defence stage, the
 * item sheet's tags and the Silver control. Ammunition has no such field.
 * @param {unknown} item
 * @returns {boolean}
 */
export const silverOf = (item) => getPath(item, "system.special.silver") === true;

/**
 * The item update that types a weapon's base damage: a pick replaces the whole
 * set with the system's key for it, and a blank pick clears the set.
 * @param {string | null | undefined} key
 * @returns {{"system.damage.base.types": string[]}}
 */
export function damageTypeUpdate(key) {
  const core = key ? coreDamageKey(key) : null;
  return { "system.damage.base.types": core ? [core] : [] };
}

/**
 * The damage type of a weapon item: the first type its own base damage states
 * (`ownDamageType`), or null when it states none. Nothing else is consulted,
 * so a weapon the roll deals untyped reads untyped.
 * @param {unknown} item
 * @returns {string|null} a DAMAGE_TYPES key
 */
export const damageTypeOf = (item) => ownDamageType(item);

/**
 * Localised label for a damage type key: the system's own (`ACKS.damage.type.*`), the vocabulary's label offline.
 * @param {string | null | undefined} key
 * @returns {string}
 */
export function damageTypeLabel(key) {
  if (!key) return "";
  const lang = `ACKS.damage.type.${key === "varies" ? CORE_VARIES : key}`;
  return locOr(lang, isDamageKey(key) ? DAMAGE_TYPES[key].label : key);
}

/**
 * Whether an item is a weapon.
 * @param {Item.Stored} item
 * @returns {item is Item.Stored & Item.OfType<"weapon">}
 */
const isWeapon = (item) => item.type === ITEM_TYPE.weapon;

/**
 * The attack options one equipped weapon yields: melee, missile or both; none for any other item.
 * @param {Actor.Implementation | null | undefined} actor
 * @param {Item.Stored} w
 * @returns {AttackOption[]}
 */
function weaponOptions(actor, w) {
  if (!isWeapon(w) || !w.system.equipped) return [];
  const damageType = damageTypeOf(w);
  const base = { label: referredName(w), itemId: w.id, damageType, icon: damageTypeIcon(damageType), damage: w.system.damage.base.formula, at: 1 };
  // The die a melee swing deals is the one in the grip the weapon is held
  // in; `damage` stays the item's own base die, the field an edit writes.
  const api = equipmentApi();
  const held = api?.heldGrip?.(actor, w, "melee") ?? null;
  const melee = held ? { heldDamage: held.formula, damageMode: held.mode, dmgTip: api?.heldDieTip?.(held) ?? "" } : {};
  /** @type {AttackOption[]} */
  const options = [];
  if (w.system.melee) options.push({ ...base, ...melee, key: `${w.id}:melee`, type: "melee" });
  if (w.system.missile || w.system.special.thrown) options.push({ ...base, key: `${w.id}:missile`, type: "missile" });
  // A weapon flagged neither (data gap) still rolls as its sheet type.
  if (!w.system.melee && !w.system.missile) options.push({ ...base, ...melee, key: `${w.id}:melee`, type: "melee" });
  return options;
}

/**
 * The attack options an actor actually has right now.
 *
 * Built from EQUIPPED weapons: a melee weapon yields a melee option, a missile
 * weapon a ranged one, and a weapon that can be thrown yields BOTH (it is a
 * real choice at the table). With nothing equipped, the only options are
 * unarmed and improvised — including an improvised throw — which is exactly
 * what a body with empty hands can do.
 *
 * A melee option of a weapon the equipment feature can place also carries
 * `heldDamage` (the die of the grip the weapon is held in), `damageMode` (the
 * mode that die is rolled in) and `dmgTip` (where the die came from).
 *
 * @param {Actor.Implementation | null | undefined} actor
 * @returns {AttackOption[]}
 */
export function attackOptionsFor(actor) {
  /** @type {AttackOption[]} */
  const options = [];
  for (const w of actor?.items.contents ?? []) options.push(...weaponOptions(actor, w));
  if (options.length) return options;

  /** @type {(k: string, d: string) => string} */
  const L = (k, d) => locOr(`ACKS-LIB.attack.${k}`, d);
  return [
    { key: "unarmed", label: L("unarmed", "Unarmed"), type: "melee", itemId: null, damageType: "bludgeoning", icon: damageTypeIcon("bludgeoning"), damage: "", at: 1 },
    { key: "improvised", label: L("improvised", "Improvised"), type: "melee", itemId: null, damageType: null, icon: UNTYPED_ICON, damage: "", at: 1 },
    { key: "improvisedThrown", label: L("improvisedThrown", "Improvised (thrown)"), type: "missile", itemId: null, damageType: null, icon: UNTYPED_ICON, damage: "", at: 1 },
  ];
}
