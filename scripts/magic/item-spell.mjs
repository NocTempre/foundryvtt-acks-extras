// @ts-check
/**
 * A magic item's power as the spell the cast engine casts. The engine reads a
 * spell's own flag and then its library copy's; a power hands it one flag, the
 * library spell's with the power's own `extras` over it, so a spell's rows are
 * written once and every item that casts it runs them.
 *
 * Nothing is stored: the power is read from its item each time, at the address
 * a card or a record keeps in place of a spell's uuid (`power-uuid.mjs`).
 * `spellOfUuid` reads both kinds of address, so the presses of a card, a relay
 * and a declaration find an item's power as they find a spell.
 */
import { FLAG_SPELL, FLAG_SPELL_DIE, MODULE_ID, SPELL_TYPE } from "./constants.mjs";
import { lowestCasterLevel, POWER_ACTIVATION, powerOf, secondsToReset } from "./item-power.mjs";
import { clockReading } from "../lib/world-time.mjs";
import { powerUuid, splitPowerUuid } from "./power-uuid.mjs";
import { byCookbookId, byCookbookIdAsync, cookbookId } from "../lib/library.mjs";
import { referredName } from "../lib/item-model.mjs";
import { foldName } from "../lib/name-match.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";

/** @typedef {import("./item-power.mjs").ItemPower} ItemPower */

/** @typedef {{uuid: string, id: string, name: string, img: string, isOwner: boolean, parent: object, flags: Record<string, Record<string, unknown>|undefined>, getFlag: (scope: string, key: string) => unknown, update: (data: object) => Promise<unknown>}} CarrierItem */

/** @typedef {Record<string, unknown>} SpellFlag */

/**
 * A stored item as the item its power reads.
 * @param {object} item
 * @returns {CarrierItem}
 */
export const carrierOf = (item) => /** @type {CarrierItem} */ (item);

/** The flag a spell keeps its saved cast under (`lib/throw-dialog.mjs`), kept on the item once for each power. */
const EDITS = "throwEdits";
/** The id the cast window keeps its changes under. */
const CAST = "cast";

/** A spell named by its document rather than by its importer id. */
export const DOC_UUID = /^(?:Actor|Compendium|Item)\./u;

/** @type {Record<string, object|undefined>} The casting time an activation reads as; any other is an action. */
const CASTING_TIMES = { [POWER_ACTIVATION.round]: { shape: "round" }, [POWER_ACTIVATION.turn]: { shape: "timed", value: 1, unit: "turns" } };

/** The save a Spells save becomes where the item says so (JJ pp.144, 149, 153). */
const SPELL_SAVE = "spell";

/**
 * The spell a power casts, from the library or the document it names, null for a power of its own or a spell not imported.
 * @param {ItemPower} power
 * @returns {{name: string, img: string, system: object, flags?: Record<string, SpellFlag|undefined>}|null}
 */
function librarySpell({ spell }) {
  if (!spell) return null;
  return /** @type {ReturnType<typeof librarySpell>} */ (/** @type {unknown} */ (DOC_UUID.test(spell) ? fromUuidSync(spell) : byCookbookId("Item", spell)));
}

/**
 * Resolves once the spell a power casts is held, so it can be read synchronously.
 * @param {ItemPower} power
 * @returns {Promise<unknown>}
 */
export async function powerReady({ spell }) {
  if (!spell) return null;
  return DOC_UUID.test(spell) ? fromUuid(spell) : byCookbookIdAsync("Item", spell);
}

/**
 * The spell flag the engine reads for a power.
 * @param {ItemPower} power
 * @returns {SpellFlag}
 */
function flagOfPower(power) {
  const own = /** @type {SpellFlag} */ (librarySpell(power)?.flags?.[MODULE_ID]?.[FLAG_SPELL] ?? {});
  const flag = { ...own, ...power.extras };
  const save = /** @type {{category?: string}|undefined} */ (flag["save"]);
  // The item's activation stands in place of the spell's casting time and of its being a ritual, and wearing it in place of the spell's duration.
  if (power.activation === POWER_ACTIVATION.spell) return { ...flag, ritual: false };
  return { ...flag, ...(power.activation === POWER_ACTIVATION.worn ? { duration: { shape: "perpetual" } } : {}), ritual: false, castingTime: CASTING_TIMES[power.activation] ?? { shape: "action" }, ...(power.saveAs && save?.category === SPELL_SAVE ? { save: { ...save, category: power.saveAs } } : {}) };
}

/**
 * The dawn's distance from midnight in seconds, as the world sets its dawn.
 * @returns {number}
 */
export function dawnSeconds() {
  const reading = clockReading();
  return reading ? reading.dawn * reading.secondsPerHour : 0;
}

/** @type {(item: CarrierItem) => number} The class level of an ability's holder. */
const holderLevel = ({ parent }) => Number(/** @type {{system?: {details?: {level?: unknown}}}} */ (parent).system?.details?.level) || 0;

/**
 * What the cast window keeps, addressed to the item: each power's own entry.
 * @param {string} key  the power's key
 * @returns {string}
 */
const editId = (key) => `${CAST}-${key}`;

/**
 * A power as a spell on its item's bearer.
 * @param {CarrierItem} item
 * @param {ItemPower} power
 */
export function itemSpell(item, power) {
  const itemName = () => power.name || (power.ability ? item.name : referredName(/** @type {object} */ (item)));
  return {
    documentName: "Item",
    type: SPELL_TYPE,
    power,
    carrier: item,
    parent: item.parent,
    isOwner: item.isOwner,
    img: item.img,
    id: powerUuid({ uuid: item.id }, power.key),
    uuid: powerUuid(item, power.key),
    /**
     * What the cast reads its level from; a level set by hand on the power is the item's whole, and a power that answers to its maker alone is cast at the maker's own (null).
     * @param {Parameters<typeof lowestCasterLevel>[1]} classes
     * @returns {{lowest: number|null, bonus: number, own?: number}|null}
     */
    level: (classes) => {
      // An ability casts at the higher of the lowest level that casts the spell and its holder's own (JJ p. 307).
      if (power.ability) return { lowest: lowestCasterLevel(power.spell, classes), bonus: 0, own: holderLevel(item) };
      if (power.casterLevel) return { lowest: power.casterLevel, bonus: 0 };
      return power.maker ? null : { lowest: lowestCasterLevel(power.spell, classes), bonus: power.bonus };
    },
    reset: () => secondsToReset(item, power, dawnSeconds()),
    get name() {
      const spell = librarySpell(power)?.name;
      return spell && foldName(spell) !== foldName(itemName()) ? `${spell} (${itemName()})` : itemName();
    },
    get system() {
      return librarySpell(power)?.system ?? {};
    },
    get flags() {
      const die = { .../** @type {object|undefined} */ (librarySpell(power)?.flags?.[MODULE_ID]?.[FLAG_SPELL_DIE]), .../** @type {object|undefined} */ (item.flags[MODULE_ID]?.[FLAG_SPELL_DIE]) };
      // A power of its own stacks by its item, which is what its library copy is found by.
      return { [MODULE_ID]: { cookbook: sourceStamp({ id: DOC_UUID.test(power.spell) ? "" : power.spell || cookbookId(/** @type {object} */ (item)) }, { run: false, require: [] }), [FLAG_SPELL]: flagOfPower(power), [FLAG_SPELL_DIE]: die } };
    },
    /**
     * @param {string} scope
     * @param {string} key
     * @returns {unknown}
     */
    getFlag(scope, key) {
      if (scope === MODULE_ID && key === EDITS) {
        const kept = /** @type {Record<string, unknown>|undefined} */ (item.getFlag(scope, key));
        return { ...kept, [CAST]: kept?.[editId(power.key)] };
      }
      return /** @type {Record<string, Record<string, unknown>|undefined>} */ (this.flags)[scope]?.[key];
    },
    /**
     * @param {Record<string, unknown>} data
     * @returns {Promise<unknown>}
     */
    update(data) {
      const at = `flags.${MODULE_ID}.${EDITS}.`;
      return item.update(Object.fromEntries(Object.entries(data).map(([path, value]) => [path === `${at}${CAST}` ? `${at}${editId(power.key)}` : path, value])));
    },
  };
}

/** @typedef {ReturnType<typeof itemSpell>} ItemSpell */

/**
 * The power a spell stands for, null for a spell of its own.
 * @param {unknown} spell
 * @returns {ItemSpell|null}
 */
const asPower = (spell) => (/** @type {{power?: object}|null} */ (spell)?.power ? /** @type {ItemSpell} */ (spell) : null);

/** @type {(spell: unknown) => ItemPower|null} The power a spell stands for, null for a spell of its own. */
export const powerOfSpell = (spell) => asPower(spell)?.power ?? null;

/**
 * Resolves once what a power reads is held; null for a spell of its own.
 * @param {unknown} spell
 * @returns {Promise<unknown>|null}
 */
export function powerSpellReady(spell) {
  const power = powerOfSpell(spell);
  return power && powerReady(power);
}

/**
 * The item's own longest times for a power's effect, none for a spell of its own.
 * @param {unknown} spell
 * @returns {{cap?: ItemPower["cap"], reset?: number|null}}
 */
export function powerLimits(spell) {
  const own = asPower(spell);
  return own ? { cap: own.power.cap, reset: own.reset() } : {};
}

/**
 * What a power's caster level is read from, null for a spell of its own.
 * @param {unknown} spell
 * @param {unknown[]} classes
 * @returns {ReturnType<ItemSpell["level"]>|null}
 */
export const powerLevel = (spell, classes) => asPower(spell)?.level(/** @type {Parameters<ItemSpell["level"]>[0]} */ (classes)) ?? null;

/**
 * The spell at an address: a spell document, or the power of an item that
 * stands as one. Null where neither is there now.
 * @param {unknown} address
 * @returns {Item.Stored|null}
 */
export function spellOfUuid(address) {
  if (typeof address !== "string" || !address) return null;
  const { uuid, key } = splitPowerUuid(address);
  const doc = /** @type {unknown} */ (fromUuidSync(uuid));
  if (!key || !doc) return /** @type {Item.Stored|null} */ (doc ?? null);
  const item = /** @type {CarrierItem} */ (doc);
  const power = powerOf(item, key);
  return power ? /** @type {Item.Stored} */ (/** @type {unknown} */ (itemSpell(item, power))) : null;
}

/**
 * The power an actor's item casts, by the id its spell carries, for a summoning
 * that names the spell it was cast from (`lib/actor-spells.mjs`).
 * @param {import("../lib/actor-spells.mjs").ActorLike} actor
 * @param {string} id
 * @returns {object|null}
 */
export function powerSpellOn(actor, id) {
  const { uuid, key } = splitPowerUuid(id);
  const item = key ? /** @type {CarrierItem|undefined} */ (actor.items?.get?.(uuid)) : null;
  const power = item ? powerOf(item, key) : null;
  return item && power ? itemSpell(item, power) : null;
}
