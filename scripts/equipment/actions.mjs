/* global game, ui, CONFIG */
/**
 * Sheet-triggered equipment ACTIONS — the mutations the wear-bucket controls
 * invoke. Kept out of the render code (sheet.mjs) so each is unit-testable
 * against mock documents, and exposed on the module API for macros.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { FLAG_GEAR } from "../lib/constants.mjs";
import { setWorn, wornChange, declaresSlots, slotsOf, isEquippable, gearOf, bundleSizeOf, referredName } from "../lib/item-model.mjs";
import { LIGHT_SOURCES } from "../lib/light.mjs";
import { ITEM_TYPE, isWearSlot, isNaturalMark } from "../lib/vocab.mjs";
import { specKey } from "../lib/typed-modifiers.mjs";
import { naturalTypeOf } from "../monsters/natural-weapons.mjs";
import { MASTERWORK, SYSTEM_WEAPON_CATEGORY, WEAPON_CATEGORY } from "./config.mjs";
import { equipmentClass, classifyWeapon, GRIPS, WEAPON_CATEGORY_VALUES, inferredGearFlag, CORE_SIZE_UNSTATED } from "./profiles.mjs";
import { consumeItem, roundsOf } from "./ammo.mjs";
import { rowsSettled } from "./weapon-rows.mjs";
import { unarmedDieOf } from "./attack-mods.mjs";
import {
  tableFor, importedTable, importedNeedsReroll, accumulateImported,
} from "./overlays/scavenged.mjs";
import { recomputeItemFields, scavengedOf, itemLossAcOf, heldMasterwork } from "./properties.mjs";
import { replaceFamily } from "./variation-items.mjs";
import { seenByUser } from "../lib/variation-read.mjs";
import { libraryVariationOrWarn } from "./printed-layers.mjs";
import { unset } from "../lib/util.mjs";
import { weaponBaseDamage } from "../lib/damage-type.mjs";
import { isMissingRow } from "../lib/tables.mjs";
import { boardOptions } from "../lib/attack-board.mjs";
import { rollThrow } from "../lib/throws.mjs";
import { OPENS_SECRETS } from "../lib/secrets.mjs";
import { trueIdentityOf, disguisePatch, revealPatch, maskDescription } from "./disguise-logic.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { equipmentSets, refuseNull } from "./rules.mjs";
import { monsterSets } from "../monsters/rules.mjs";

function notify(key, data) {
  const full = `ACKS-EQUIPMENT.action.${key}`;
  const msg = game.i18n?.has?.(full) ? game.i18n.format(full, data) : full;
  ui.notifications?.info?.(msg);
}

/* -------------------------------------------------------------------------- */
/*  #1 Torch: ready one from the stack as a wieldable light-weapon            */
/* -------------------------------------------------------------------------- */

/**
 * The item payload a readied torch becomes — a SINGLE weapon (it states no
 * quantity, so the system's default of one stands), melee AND thrown (so core's range selector offers
 * both a swing and a hurl), flagged a light source. Pure, so a test can assert
 * the shape without Foundry. Its damage die and type are the weapon table's
 * row for a torch and nothing else: a table with no torch row readies none.
 * @returns {object|null} null when `item` is not a preparable light-weapon.
 */
export function readiedWeaponData(item) {
  const name = item?.name ?? "";
  const own = equipmentClass(name);
  // Core's compendium names the stack "Torches (6)", which the importer's
  // strict classifier passes over; the light model's torch pattern is what
  // this control keys on instead (DECISIONS.md, "A weapon that needs both
  // hands is held in both (2026-09-07)").
  const stackIsTorch = !own && LIGHT_SOURCES.torch.consumes.test(name);
  const klass = own ?? (stackIsTorch ? equipmentClass("torch") : null);
  if (klass?.prepareAs !== "weapon") return null;
  const torchLabel = LIGHT_SOURCES.torch.label;
  // A stack's stated weight covers a whole bundle (`gear.per` units), and the
  // stack keeps weighing its remainder by the bundle; the one drawn carries
  // its own share, or the bundle would be weighed again in hand.
  const per = bundleSizeOf(item);
  return {
    name: stackIsTorch ? (game.i18n?.has?.(torchLabel) ? game.i18n.localize(torchLabel) : "Torch") : item.name,
    type: "weapon",
    img: item.img,
    system: {
      damage: weaponBaseDamage(klass.damage ?? "", klass.damageType),
      melee: klass.melee ?? true,
      missile: klass.missile ?? true,
      bonus: { attack: 0, damage: 0 },
      equipped: false,
      // The new document stores the stack's own price: a copy of the data, not a figure shown to a seat.
      cost: Number(item.system?.cost ?? 0),
      weight: Number(item.system?.weight ?? 0) / per,
      weight6: Number(item.system?.weight6 ?? 0) / per,
    },
    flags: {
      [MODULE_ID]: { light: true, readied: true },
    },
  };
}

/**
 * Ready one torch from a carried stack: create the wieldable weapon-torch and
 * decrement the bundle (deleting the stack when the last one is drawn). No-op
 * with a warning when the stack is empty or the item is not a preparable light
 * source — a control that answers nothing reads as a hung sheet.
 *
 * The stack itself is never in hand (see docs/equipment/DECISIONS.md, "Two
 * hands are two places, and a torch is equipped by readying it (2026-09-07)");
 * `draw` readies and draws it in one gesture.
 * @param {object} [opts]
 * @param {boolean} [opts.draw] put the readied torch in hand at once.
 * @returns {Promise<Item|null>} the created weapon, or null.
 */
export async function prepareTorch(actor, item, { draw = false } = {}) {
  await rowsSettled();
  const data = readiedWeaponData(item);
  if (!data) {
    notify("notReadiable", { item: referredName(item) });
    return null;
  }
  if (roundsOf(item) < 1) {
    notify("noStock", { item: referredName(item) });
    return null;
  }
  const [created] = (await actor?.createEmbeddedDocuments?.("Item", [data])) ?? [];
  const left = await consumeItem(item, 1);
  if (left <= 0) await item.delete?.();
  notify("readied", { item: referredName(item) });
  if (draw && created) await drawItem(created);
  return created ?? null;
}

/* -------------------------------------------------------------------------- */
/*  #3 Unarmed strike (RR p. 299)                                            */
/* -------------------------------------------------------------------------- */

/**
 * The synthetic weapon an unarmed strike rolls through (RR p.299). The
 * Unarmed Fighting proficiency changes only lethality, not the die — so
 * there is one die here: the character's own, else the world's
 * (`unarmedDieOf`). With none the weapon carries a blank formula and the
 * damage prompt asks for one. Melee only.
 */
export function unarmedStrikeData(actor = null) {
  return {
    name: game.i18n?.has?.("ACKS-EQUIPMENT.action.unarmed")
      ? game.i18n.localize("ACKS-EQUIPMENT.action.unarmed")
      : "Unarmed Strike",
    type: "weapon",
    img: "icons/skills/melee/unarmed-punch-fist.webp",
    system: { damage: { base: { formula: unarmedDieOf(actor) ?? "" } }, melee: true, missile: false, bonus: { attack: 0, damage: 0 }, equipped: false },
  };
}

/**
 * The strikes `rollUnarmed` built, by item. Membership is the whole of "is an
 * unarmed strike": the weapon is built per throw, so an answer typed for it
 * cannot be kept on it (`unarmed-prompt.mjs` keeps it on the character or the world),
 * and it carries no id to tell it by.
 */
const strikes = new WeakSet();

/** Whether `item` is a strike `rollUnarmed` built, by identity. */
export const isUnarmedStrike = (item) => item !== null && typeof item === "object" && strikes.has(item);

/**
 * Make an unarmed attack: build an UNSAVED weapon on the actor and run it
 * through the system's own attack throw (targets, throw, damage). No document
 * is persisted — the item exists only for the roll — and because it has no
 * id, the per-weapon modifiers that read the loadout cleanly skip it. With no
 * die imported the formula is blank and the damage prompt asks for one
 * (`unarmed-prompt.mjs`); a closed prompt cancels the throw.
 *
 * @param {Actor} actor
 * @param {{event?: Event, skipDialog?: boolean, asFilled?: boolean}} [options]
 */
export function rollUnarmed(actor, options = {}) {
  const weapon = unarmedStrike(actor);
  if (!weapon) return null;
  const { skipDialog, acksLib } = boardOptions(options.event, options.asFilled);
  return actor.makeAttackThrow({ item: weapon, attackType: "melee", skipDialog: options.skipDialog ?? skipDialog, acksLib });
}

/**
 * The unsaved weapon an unarmed strike rolls through, registered as a strike
 * (`isUnarmedStrike`). A surface that states the strike's attack bonus asks the
 * attack seam with this weapon, so it reads what the roll reads.
 * @param {Actor} actor
 * @returns {Item|null} null without an actor or an item class
 */
export function unarmedStrike(actor) {
  const cls = globalThis.CONFIG?.Item?.documentClass;
  if (!actor || !cls) return null;
  const weapon = new cls(unarmedStrikeData(actor), { parent: actor });
  strikes.add(weapon);
  return weapon;
}

/* -------------------------------------------------------------------------- */
/*  #3a A natural attack a power grants                                       */
/* -------------------------------------------------------------------------- */

/** The mark a natural attack carries when its row names no natural weapon of the vocabulary. */
const NATURAL_MARK = "strike";

/**
 * The natural attacks an actor's powers grant: one entry per `naturalAttack`
 * row among the typed rows (`flags["acks-extras"].extras.effects`) of the items
 * it holds. `key` names the row by what it states, so a pinned roll survives
 * the rows being rewritten (`specKey`), unless the row carries a key of its own.
 * @param {Actor|null} actor
 * @returns {{item: Item, row: object, key: string}[]}
 */
export function naturalAttackRows(actor) {
  const out = [];
  for (const item of actor?.items ?? []) {
    const rows = item.flags?.[MODULE_ID]?.extras?.effects;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (row?.type === "naturalAttack") out.push({ item, row, key: row.key || specKey(row) });
    }
  }
  return out;
}

/**
 * The damage type a natural attack row deals: the first the row states, else the
 * imported type of its natural weapon (`naturalTypeOf`), else none.
 */
export function naturalAttackType(row) {
  const stated = Array.from(row?.damage ?? []).find(Boolean);
  if (stated) return stated;
  return naturalTypeOf(row?.naturalWeapon);
}

/**
 * The synthetic weapon a power's natural attack rolls through: melee only, the
 * row's die and damage type, and the `naturalWeapon` flag that brings it under
 * the natural-attack domains and the election (`isNaturalAttack`) and out of
 * the proficiency package. A row naming no natural weapon of the vocabulary
 * takes a generic mark, since the row's kind is what makes it natural. Null
 * where the row has no die: no figure stands in for one.
 * @param {{item: Item, row: object}} entry  one of `naturalAttackRows`
 * @returns {object|null}
 */
export function naturalStrikeData({ item, row }) {
  const die = String(row?.roll ?? "").trim();
  if (!die) return null;
  return {
    name: item.name,
    type: "weapon",
    img: item.img,
    system: { damage: weaponBaseDamage(die, naturalAttackType(row)), melee: true, missile: false, bonus: { attack: 0, damage: 0 }, equipped: false },
    flags: { [MODULE_ID]: { naturalWeapon: isNaturalMark(row.naturalWeapon) ? row.naturalWeapon : NATURAL_MARK } },
  };
}

/**
 * Make a power's natural attack: build an UNSAVED weapon from its row and run
 * it through the system's own attack throw, as `rollUnarmed` does. Nothing is
 * persisted, nothing is a good, and no hand is spent. A row with no die rolls
 * nothing and says why.
 * @param {Actor} actor
 * @param {{item: Item, row: object}} entry  one of `naturalAttackRows`
 * @param {{event?: Event, skipDialog?: boolean}} [options]
 */
function throwNatural(actor, entry, options = {}) {
  if (!actor || !entry || !globalThis.CONFIG?.Item?.documentClass) return null;
  const weapon = naturalStrike(actor, entry);
  if (!weapon) {
    notifyGuidance("warn", game.i18n.format("ACKS-EQUIPMENT.action.naturalNoDie", { name: entry.item.name }));
    return null;
  }
  const { skipDialog, acksLib } = boardOptions(options.event);
  return actor.makeAttackThrow({ item: weapon, attackType: "melee", skipDialog: options.skipDialog ?? skipDialog, acksLib });
}

/** `throwNatural` as an entry of the monsters' `generate` set: the damage types of the natural weapons load first. */
export const rollNatural = monsterSets.generate.command(throwNatural);

/**
 * The unsaved weapon a power's natural attack rolls through (`naturalStrikeData`),
 * which a surface stating the attack's bonus asks the attack seam with.
 * @param {Actor} actor
 * @param {{item: Item, row: object}} entry  one of `naturalAttackRows`
 * @returns {Item|null} null where the row has no die or there is no item class
 */
export function naturalStrike(actor, entry) {
  const cls = globalThis.CONFIG?.Item?.documentClass;
  const data = cls ? naturalStrikeData(entry) : null;
  return data ? new cls(data, { parent: actor }) : null;
}

/* -------------------------------------------------------------------------- */
/*  #3 Draw / sheathe — the equip toggle with a combat verb                   */
/* -------------------------------------------------------------------------- */

/**
 * Sheathe a wielded weapon (unequip it). The hand it was drawn into goes with
 * it, so the next draw places it afresh rather than into a hand it no longer
 * holds.
 */
export async function sheatheItem(item) {
  return item?.update?.({ "system.equipped": false, [`flags.${MODULE_ID}.${ITEM_FLAGS.WORN_HAND}`]: unset() });
}
/**
 * Hang a weapon undrawn at a place outside the hands: not equipped, its
 * `wornAt` the place, which a later draw keeps and a sheathe returns to. A
 * weapon that declares its slots is refused a place it does not declare, and
 * one that declares none hangs anywhere.
 * @param {Item.Stored} item a weapon
 * @param {string} slot a WEAR_SLOTS key that is not a hand
 * @returns {Promise<boolean>} false when the weapon declares slots without this one; nothing is written
 */
export async function sheatheAt(item, slot) {
  const change = sheatheChange(item, slot);
  if (change) await item.update(change);
  return Boolean(change);
}

/** @type {(item: Item.Stored, slot: string) => Record<string, unknown> | null} The change `sheatheAt` writes, or null where the weapon refuses the place. */
export function sheatheChange(item, slot) {
  if (declaresSlots(item) && !slotsOf(item).includes(slot)) return null;
  return {
    "system.equipped": false,
    [`flags.${MODULE_ID}.${ITEM_FLAGS.WORN_HAND}`]: unset(),
    [`flags.${MODULE_ID}.${FLAG_GEAR}.wornAt`]: slot,
  };
}

/**
 * Take a weapon off the body altogether: undrawn, and no longer hanging
 * anywhere (`sheatheItem` keeps the place it was drawn from).
 */
export async function looseWeapon(item) {
  const hanging = Boolean(gearOf(item).wornAt);
  if (!item?.system?.equipped && !hanging) return null;
  const update = { "system.equipped": false, [`flags.${MODULE_ID}.${ITEM_FLAGS.WORN_HAND}`]: unset() };
  if (hanging) update[`flags.${MODULE_ID}.${FLAG_GEAR}.wornAt`] = "";
  return item.update(update);
}

/**
 * Draw a carried weapon (equip it); the wear resolver places it. The draw
 * waits for the weapon rows (`rowsSettled`): the equip limit and the hand it
 * lists in are weighed from the weapon's size, which the rows state.
 */
export async function drawItem(item) {
  await rowsSettled();
  return item?.update?.({ "system.equipped": true });
}
/**
 * Draw a weapon INTO a named hand, "main" or "off" — what a drop on that
 * place means. One write, so the equip limit weighs the draw once. The name
 * is where the sheet lists it; the hand count is the loadout's and never
 * reads it. Any other name is a plain draw. Waits for the weapon rows like
 * `drawItem`.
 */
export async function drawInto(item, hand) {
  if (hand !== "main" && hand !== "off") return drawItem(item);
  await rowsSettled();
  return item?.update?.(drawChange(hand));
}

/** @type {(hand: "main" | "off" | null) => Record<string, unknown>} The change a draw writes: into a named hand, or a plain one. */
export const drawChange = (hand) => ({ "system.equipped": true, ...(hand ? { [`flags.${MODULE_ID}.${ITEM_FLAGS.WORN_HAND}`]: hand } : {}) });

/* -------------------------------------------------------------------------- */
/*  #3b Where gear sits — the declaration, and correcting it                  */
/* -------------------------------------------------------------------------- */

/** The sentinel the slot control uses for "let the module infer it". */
export const SLOT_AUTO = "auto";
/** The sentinel for "this is carried, not worn" — a real answer, not absence. */
export const SLOT_NONE = "none";

/**
 * Declare the whole set of places a piece of gear may sit, rather than one —
 * a weapon may be held in a hand and also ride stowed elsewhere (a scabbard,
 * a strap) at once. An empty list is the `none` answer (carried, worn
 * nowhere); passing null clears the declaration back to inference.
 */
export async function setGearSlotList(item, slots) {
  if (!item) return false;
  if (slots == null) {
    await item.update({ [`flags.${MODULE_ID}.${FLAG_GEAR}.slots`]: unset() });
    return true;
  }
  const list = [...new Set(slots.filter(isWearSlot))];
  await item.update({ [`flags.${MODULE_ID}.${FLAG_GEAR}.slots`]: list });
  return true;
}

/* -------------------------------------------------------------------------- */
/*  #3c What a weapon IS — the declarations that outrank every inference       */
/* -------------------------------------------------------------------------- */

/**
 * Declare WHICH RAW weapon this is — the answer the proficiency check, the
 * Weapon Focus group, the damage type and every derived default hang off.
 * `auto` clears the declaration and hands the question back to
 * `weaponIdentity`.
 */
export async function setWeaponProfile(item, key) {
  if (!item) return false;
  const path = `flags.${MODULE_ID}.${ITEM_FLAGS.PROFILE_KEY}`;
  if (key === SLOT_AUTO || !key) await item.update({ [`flags.${MODULE_ID}.${ITEM_FLAGS.PROFILE_KEY}`]: unset() });
  else await item.update({ [path]: key });
  return true;
}

/**
 * Declare a weapon's size (RR p. 127) in the system's own `size` field;
 * `auto` writes the system's unstated value, which returns it to the table's.
 */
export async function setWeaponSize(item, size) {
  if (!item) return false;
  const stated = size === SLOT_AUTO || !size ? CORE_SIZE_UNSTATED : size;
  await item.update({ "system.size": stated });
  return true;
}

/** Declare which grips a weapon offers: `1h`, `versatile`, `2h`, or `auto`. */
export async function setWeaponGrips(item, grips) {
  if (!item) return false;
  if (grips === SLOT_AUTO || !GRIPS.has(grips)) await item.update({ [`flags.${MODULE_ID}.${ITEM_FLAGS.GRIPS}`]: unset() });
  else await item.update({ [`flags.${MODULE_ID}.${ITEM_FLAGS.GRIPS}`]: grips });
  return true;
}

/**
 * Declare which proficiency class a weapon belongs to — a `WEAPON_CATEGORY`
 * value — or `auto` to take the table row's own. The class is what a class
 * training grant is matched against, so this is the declaration that lets a
 * weapon no row identifies count as trained. It is stored in the system's own
 * `category`, as the import stores it; only a declared `other` is the module's
 * flag, since the system's `other` is what an item nobody classed holds.
 * @param {Item | null} item
 * @param {string} category
 * @returns {Promise<boolean>}
 */
export async function setWeaponCategory(item, category) {
  if (!item) return false;
  const system = Object.keys(SYSTEM_WEAPON_CATEGORY).find((key) => SYSTEM_WEAPON_CATEGORY[key] === category);
  await item.update({
    "system.category": system ?? "other",
    [`flags.${MODULE_ID}.${ITEM_FLAGS.CATEGORY}`]: category === WEAPON_CATEGORY.OTHER ? category : unset(),
  });
  return true;
}

/**
 * State the heading of the weapon table the item is listed under, which places
 * it among the kinds a class or a fighting style names; blank removes it.
 * @param {Item | null} item
 * @param {string} heading
 * @returns {Promise<boolean>}
 */
export async function setWeaponHeading(item, heading) {
  if (!item) return false;
  const block = heading.trim();
  await item.update({ [`flags.${MODULE_ID}.weapon`]: block ? { block } : unset() });
  return true;
}

/** What an armour document is when it is no suit and no shield; such a piece is never the base a magic armour is dealt on. */
export const ARMOR_PIECES = Object.freeze(["helmet", "barding"]);

/**
 * The class a weapon states for itself, off the module's flag or the system's own field; null where neither says.
 * @param {{getFlag(scope: string, key: string): unknown, system: {category?: string}}} item
 * @returns {string | null}
 */
export function declaredWeaponClass(item) {
  const flag = /** @type {string | undefined} */ (item.getFlag(MODULE_ID, ITEM_FLAGS.CATEGORY));
  if (flag && WEAPON_CATEGORY_VALUES.has(flag)) return flag;
  return Object.entries(SYSTEM_WEAPON_CATEGORY).find(([key]) => key === item.system.category)?.[1] ?? null;
}

/**
 * The text box that shows a weapon's heading.
 * @param {{getFlag(scope: string, key: string): unknown}} item
 * @param {boolean} editing
 * @returns {HTMLInputElement}
 */
export function weaponHeadingField(item, editing) {
  const flag = /** @type {{block?: string} | undefined} */ (item.getFlag(MODULE_ID, "weapon"));
  const box = document.createElement("input");
  box.className = "acks-input acks-input--line acks-extras-item-sheet__prop-input";
  box.type = "text";
  box.disabled = !editing;
  box.value = flag?.block ?? "";
  return box;
}

/**
 * The piece an armour document states, as this import or an older one stored it; null for a suit or a shield.
 * @param {{getFlag(scope: string, key: string): unknown}} item
 * @returns {string | null}
 */
export function armorPieceOf(item) {
  const flag = /** @type {Record<string, unknown> | undefined} */ (item.getFlag(MODULE_ID, "armor"));
  return ARMOR_PIECES.find((k) => flag?.["piece"] === k || flag?.[k] === true) ?? null;
}

/**
 * State which piece of armour the item is, one of `ARMOR_PIECES`; anything else is a suit, which states nothing.
 * @param {Item | null} item
 * @param {string} piece
 * @returns {Promise<boolean>}
 */
export async function setArmorPiece(item, piece) {
  if (!item) return false;
  await item.update({ [`flags.${MODULE_ID}.armor`]: ARMOR_PIECES.includes(piece) ? { piece } : unset() });
  return true;
}

/** What it costs to take something out of this container (RR pp. 293-294). */
export async function setGearAccess(item, value) {
  if (!item) return false;
  await item.update({ [`flags.${MODULE_ID}.${FLAG_GEAR}.access`]: value === SLOT_AUTO ? "" : value });
  return true;
}

/**
 * The container record's keys that describe what goes in — the kinds taken,
 * the refusal, and a capacity stated on the record (`lib/storage.mjs` stamps
 * one on the container it makes). The lock, its keys and the row's fold are the
 * record's other half and are never these.
 */
export const HOLDING_KEYS = Object.freeze(["accepts", "refusal", "capacity"]);

/**
 * Declare that this takes gear, or that it does not — the field the item
 * sheet's Holds toggle shows (`holdsGear`). On leaves any stated capacity
 * alone and states none: a container with no limit, whose surface shows no
 * capacity. Off clears the declaration, the capacity, and the
 * container record's `HOLDING_KEYS`, so it holds nothing and a later Annotate
 * does not declare it again; the record goes with them only when nothing else
 * is left in it, so a lock or a key keeps the item a container.
 */
export async function setGearHolds(item, on) {
  if (!item) return false;
  const G = `flags.${MODULE_ID}.${FLAG_GEAR}`;
  if (on) {
    await item.update({ [`${G}.holds`]: true });
    return true;
  }
  const changes = { [`${G}.holds`]: false, [`${G}.capacity`]: null };
  const R = `flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINER}`;
  const record = item.getFlag?.(MODULE_ID, ITEM_FLAGS.CONTAINER);
  if (record && typeof record === "object") {
    if (Object.keys(record).every((k) => HOLDING_KEYS.includes(k))) changes[R] = unset();
    else for (const k of HOLDING_KEYS.filter((key) => key in record)) changes[`${R}.${k}`] = unset();
  }
  await item.update(changes);
  return true;
}

/**
 * Drop the container record from an item-sheet submit that none of its own
 * fields fired. Every submit carries the record's fields as last drawn, so one
 * fired by another control, the Holds toggle among them, would write back a
 * record that control had just taken away. Mutates and returns `data`, the
 * expanded form object; `firedName` is the `name` of the control that fired.
 */
export function containerFieldsOnlyWhenFired(data, firedName) {
  const flags = data?.flags?.[MODULE_ID];
  if (!flags || !(ITEM_FLAGS.CONTAINER in flags)) return data;
  if (String(firedName ?? "").startsWith(`flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINER}.`)) return data;
  delete flags[ITEM_FLAGS.CONTAINER];
  return data;
}

/**
 * Declare the weight of ordinary equipment this harness secures, in stone —
 * the book's figure, read from the item's own text by the annotate pass or
 * typed here. Blank is unstated, and an unstated harness secures nothing.
 */
export async function setGearRelief(item, value) {
  if (!item) return false;
  const raw = String(value ?? "").trim();
  const relief = raw === "" ? null : Math.max(0, Number(raw));
  if (raw !== "" && !Number.isFinite(relief)) return false;
  await item.update({ [`flags.${MODULE_ID}.${FLAG_GEAR}.relief`]: relief });
  return true;
}

/**
 * Declare which carrying device a piece of gear is.
 * @param {Item} item
 * @param {string} kind `ITEM_FLAGS.HARNESS`, `ITEM_FLAGS.BOWQUIVER`, or blank for neither
 */
export async function setCarryingDevice(item, kind) {
  const flags = [ITEM_FLAGS.HARNESS, ITEM_FLAGS.BOWQUIVER];
  await item.update(Object.fromEntries(flags.map((flag) => [`flags.${MODULE_ID}.${flag}`, flag === kind ? true : unset()])));
}

/**
 * Declare what a loaded bowquiver counts as, in items (sixths of a stone). Blank is unstated, and weighs its parts.
 * @param {Item} item
 * @param {string} value
 */
export async function setGearLoaded(item, value) {
  const raw = value.trim();
  const loaded6 = raw === "" ? null : Math.max(0, Number(raw));
  if (raw !== "" && !Number.isFinite(loaded6)) return;
  await item.update({ [`flags.${MODULE_ID}.${FLAG_GEAR}.loaded6`]: loaded6 });
}

/**
 * Wear or remove a piece of gear that core cannot equip.
 *
 * Routed through the lib's `setWorn`, which writes whichever store the item's
 * type uses, so this never has to know that core owns `system.equipped` for
 * weapon and armour and nothing else.
 *
 * `setWorn` refuses a place the item does not declare, and gear nobody
 * annotated declares none. Such an item is declared first, with what the
 * Annotate pass would write, and in the same write put on — so long as the
 * place asked for is one of those it infers. What the item already carries
 * under the flag (a capacity a Judge typed) is kept over the inference.
 */
export async function wearItem(item, slot) {
  const change = wearChange(item, slot);
  if (change) await item.update(change);
  return Boolean(change);
}

/** @type {(item: Item.Stored | null, slot: string | null) => Record<string, unknown> | null} The change `wearItem` writes, or null where the slot is refused or nothing changes. */
export function wearChange(item, slot) {
  if (item && slot && !isEquippable(item) && !declaresSlots(item)) {
    const gear = inferredGearFlag(item);
    if (!gear?.slots.includes(slot)) return null;
    return { [`flags.${MODULE_ID}.${FLAG_GEAR}`]: { ...gear, ...gearOf(item), slots: gear.slots, wornAt: slot } };
  }
  return wornChange(item, slot);
}
/** Take a worn item off. */
export async function removeItem(item) {
  return setWorn(item, null);
}

/* -------------------------------------------------------------------------- */
/*  #4 Masterwork (RR p159): a variation of the library, on the item           */
/* -------------------------------------------------------------------------- */

/** The masterwork tiers that apply to a given item type (drives the picker). */
export function masterworkTiersFor(type) {
  if (type === ITEM_TYPE.weapon) return ["weaponToHit", "weaponToDamage", "weaponBoth"];
  if (type === ITEM_TYPE.armor) return ["armorLight", "armorAC"];
  return [];
}

/**
 * Apply (or clear) a masterwork tier on an item (RR p.159): the library's
 * variation for the tier is put on the item in the place of any masterwork
 * variation it held, and None takes it off. The variation's figures reach the
 * item's own fields through `recomputeItemFields`, from the item's ONE pristine
 * baseline plus every active layer, so masterwork and a scavenged condition
 * coexist and either can be cleared without disturbing the other.
 *
 * A tier whose variation is not imported changes nothing and says so. A swap
 * the item's other variations refuse (an enchantment supersedes masterwork)
 * leaves the tier it held, and so does a held tier this seat may not see:
 * changing it would show the player that it was there.
 * @param {Item} item
 * @param {string|null} tier a config.MASTERWORK key, or "none"/null to clear.
 * @returns {Promise<Item|boolean|null>} the variation applied, true when cleared, null when nothing changed
 */
export async function setMasterwork(item, tier) {
  if (!item) return null;
  const held = heldMasterwork(item);
  if (held && !seenByUser(held)) return null;
  const clearing = !tier || tier === "none";
  if (!clearing && !MASTERWORK[tier]) return null;
  const source = clearing ? null : await libraryVariationOrWarn(MASTERWORK[tier], game.i18n.localize("ACKS-EQUIPMENT.printed.masterworkPage"));
  if (!clearing && !source) return null;
  return replaceFamily(item, "masterwork", source);
}

/* -------------------------------------------------------------------------- */
/*  Scavenged equipment (RR p160): roll a condition onto any weapon/armour     */
/* -------------------------------------------------------------------------- */

/**
 * Clear a scavenged condition; the fields fall back to the remaining layers,
 * which include any armour class item loss has taken (`setItemLossAc`): this
 * is not the repair of that loss.
 */
export async function clearScavenged(item) {
  await recomputeItemFields(item, { scavenged: null });
  await item.unsetFlag?.(MODULE_ID, "scavenged");
}

/** Store a chosen (or rolled) condition and recompute the item's fields. */
export async function setScavenged(item, cond) {
  if (!item) return;
  if (!cond) return clearScavenged(item);
  await recomputeItemFields(item, { scavenged: cond });
  await item.setFlag?.(MODULE_ID, "scavenged", cond);
}

/**
 * Set the armour class an armour or shield has lost to item loss, as a count
 * (0 clears it). It is its own layer under its own flag: a scavenged roll,
 * pick or clear never touches it, and nothing but this writer removes it. The
 * item's fields are recomputed from the pristine baseline. False when the item
 * is not armour.
 */
export async function setItemLossAc(item, total) {
  if (!item || item.type !== ITEM_TYPE.armor) return false;
  const lost = Math.max(0, Number(total) || 0);
  await recomputeItemFields(item, { itemLossAc: lost });
  if (lost > 0) await item.setFlag?.(MODULE_ID, ITEM_FLAGS.ITEM_LOSS_AC, lost);
  else await item.unsetFlag?.(MODULE_ID, ITEM_FLAGS.ITEM_LOSS_AC);
  return true;
}

/**
 * Take armour class off an armour or shield: the amount adds to what item loss
 * has already cost it. False when the item is not armour or the amount is not
 * above zero.
 */
export async function loseArmourClass(item, amount) {
  if (!item || item.type !== ITEM_TYPE.armor || !(amount > 0)) return false;
  return setItemLossAc(item, itemLossAcOf(item) + amount);
}

/** Mark an item destroyed (or restore it): struck through and tagged on its sheet, still carried. */
export async function setDestroyed(item, on = true) {
  if (!item) return;
  if (on) await item.setFlag?.(MODULE_ID, ITEM_FLAGS.DESTROYED, true);
  else await item.unsetFlag?.(MODULE_ID, ITEM_FLAGS.DESTROYED);
}

/**
 * The rows a condition can be PICKED from, in d20 order: the reader's own
 * imported table, and nothing when there is none. Each option carries the band
 * max, which is all `setScavengedRow` needs to resolve it.
 * @returns {{value:number, label:string}[]}
 */
export function scavengedOptions(tableKey) {
  const imported = importedTable(tableKey);
  if (!imported) return [];
  return Object.values(imported)
    .filter((r) => !isMissingRow(r) && !/roll\s+again/i.test(String(r.category ?? "")))
    .sort((a, b) => Number(a.max) - Number(b.max))
    .map((r) => ({ value: Number(r.max), label: String(r.category ?? "").trim() }));
}

/** Set a scavenged condition from a chosen row (its d20 band max); null when no table is imported. */
async function chooseScavengedRow(item, tableKey, bandMax) {
  const n = Number(bandMax);
  if (!Number.isFinite(n) || !importedTable(tableKey)) return null;
  const cond = accumulateImported(tableKey, [n]);
  if (!cond.labels.length) return null;
  await setScavenged(item, cond);
  return cond;
}

/** @typedef {ReturnType<typeof accumulateImported>} Condition a scavenged condition, its landed rows added up */

/** The entry of the `gear` set that sets a scavenged condition (`chooseScavengedRow`); null where the tables did not load. */
export const setScavengedRow = /** @type {(item: object, tableKey: string, bandMax: number | string) => Promise<Condition | null>} */ (equipmentSets.gear.command(chooseScavengedRow, { refuse: refuseNull }));

/**
 * Roll a scavenged condition (RR p.160) onto any weapon or armour.
 *
 * Reads the condition table the GM imported from their own book: its bands,
 * category names, effects and resale percentages. A reroll row spawns two more
 * rolls. With no table imported for the item the roll refuses
 * quietly, writes nothing and returns null.
 *
 * Fields are written by recomputeItemFields, so a re-roll never compounds and a
 * coexisting masterwork survives. `roll` is injectable for tests.
 * @returns {Promise<{rolls:number[], tableKey:string, cond:Condition}|null>}
 */
async function rollScavenged(item, { roll } = {}) {
  if (!item || (item.type !== ITEM_TYPE.weapon && item.type !== ITEM_TYPE.armor)) return null;
  await rowsSettled();
  const profile = item.type === ITEM_TYPE.weapon ? classifyWeapon(item) : null;
  const tableKey = tableFor(item, profile);
  if (!importedTable(tableKey)) return null;

  const rolls = [];
  const queue = [0];
  let guard = 0;
  while (queue.length && guard++ < 32) {
    queue.shift();
    let v;
    if (roll) v = roll();
    else {
      // A real d20 through Foundry's roller, so dice-so-nice and the roll log see it. A table face is no throw: the plain die, with no modifier to type; a row is picked by hand instead (`setScavengedRow`).
      v = (await rollThrow({ formula: "1d20", asked: null })).total;
    }
    rolls.push(v);
    if (importedNeedsReroll(tableKey, v)) queue.push(0, 0);
  }

  const cond = accumulateImported(tableKey, rolls);
  await setScavenged(item, cond);
  return { rolls, tableKey, cond };
}

/** The entry of the `gear` set that rolls a scavenged condition (`rollScavenged`); null where the tables did not load. */
export const scavengeItem = /** @type {(item: object, options?: { roll?: () => number | undefined }) => ReturnType<typeof rollScavenged>} */ (equipmentSets.gear.command(rollScavenged, { refuse: refuseNull }));

/* -------------------------------------------------------------------------- */
/*  Apparent value / disguise (GM tool): show mundane, keep the truth hidden    */
/* -------------------------------------------------------------------------- */

/**
 * Give an item an APPARENT identity: overwrite what the sheet shows (name, value,
 * damage/AC, description, icon) with mundane values, keeping the TRUE identity in
 * a flag so the GM can Reveal it later. The real WEIGHT is untouched, so the
 * player can still carry it for encumbrance. Reversible; capturing the truth once
 * means re-disguising never loses it.
 *
 * NOT a security boundary — the flag rides on the item, which Foundry replicates
 * to the owning player's client (the same caveat containers.mjs documents for
 * locked chests). It hides the truth from the SHEET, with no player-visible
 * indicator; for genuinely secret loot, keep the real item on a GM actor until
 * it is handed over. GM-only in the UI.
 *
 * Disguising an already disguised item first puts back every field the old
 * apparent identity masked, so a field the new one leaves blank shows its true
 * value again instead of the previous mask's.
 *
 * The description is the one field that is not copied into the flag: the
 * apparent text is written in front of the true text, which sits inside a core
 * Secret block (`disguise-logic.mjs` `maskDescription`). `apparent.description`
 * left out keeps the description as it stands.
 * @param {Item} item
 * @param {{name?,cost?,damage?,ac?,description?,img?}} apparent
 */
export async function disguiseItem(item, apparent = {}) {
  if (!item) return;
  const existing = item.getFlag?.(MODULE_ID, ITEM_FLAGS.DISGUISE);
  const truth = existing?.true ?? trueIdentityOf(item);
  const restore = existing?.true ? revealPatch(item.type, existing) : {};
  const { description: text, ...stored } = apparent;
  const { description, secret } = maskDescription(item.system?.description ?? "", text, existing);
  const update = { ...restore, ...disguisePatch(item.type, stored, truth) };
  if (description !== undefined) update["system.description"] = description;
  await item.update?.(update);
  await item.setFlag?.(MODULE_ID, ITEM_FLAGS.DISGUISE, { true: truth, apparent: stored, secret });
}

/**
 * Change some fields of an item's apparent identity and keep the rest (a
 * dropped item's art and description survive a typed touch-up). A blank value
 * is stored as `null`, which every mask guard reads as "this field is not
 * masked" and which survives the flag merge that an omitted key would not. An
 * item not yet disguised takes a blank apparent text: a typed disguise has no
 * dropped text, and the true text must not show under a false name.
 * @param {Item} item
 * @param {{name?,cost?,damage?,ac?,description?,img?}} change only the fields being edited
 */
export async function setApparent(item, change = {}) {
  if (!item) return;
  const existing = item.getFlag?.(MODULE_ID, ITEM_FLAGS.DISGUISE);
  const apparent = { ...existing?.apparent, ...change };
  if (!existing && apparent.description == null) apparent.description = "";
  await disguiseItem(item, apparent);
}

/**
 * Drop the disguise, restoring the item's true identity.
 *
 * Restores only the fields the disguise actually masked, so a field it never
 * wrote keeps the owner's later edits; the guards live beside the masking
 * ones in `disguise-logic.mjs` (`revealPatch`). The description comes back as
 * the Secret block's inner HTML, and stays as it is where the Judge deleted
 * the block.
 */
export async function revealItem(item) {
  const d = item?.getFlag?.(MODULE_ID, ITEM_FLAGS.DISGUISE);
  if (!d?.true) return;
  await item.update?.(revealPatch(item.type, d, item.system?.description ?? ""), { ...OPENS_SECRETS });
  await item.unsetFlag?.(MODULE_ID, ITEM_FLAGS.DISGUISE);
}

/** Is this item wearing an apparent identity? (GM-facing.) */
export function isDisguised(item) {
  return Boolean(item?.getFlag?.(MODULE_ID, ITEM_FLAGS.DISGUISE));
}

/* -------------------------------------------------------------------------- */
/*  Shield variant (JJ pp407-408): make any shield a buckler/kite/etc.        */
/* -------------------------------------------------------------------------- */

/**
 * Set (or clear) a shield's variant. The AC correction, encumbrance, strap
 * validity, and Specialization rules all read this flag live through the
 * shield-variant overlay (the form's key in the imported `shieldVariants`
 * table), so a plain shield becomes that form with no field stamping —
 * clearing back to "standard" (the plain shield) removes the flag.
 */
export async function setShieldVariant(item, key) {
  if (!item) return;
  if (!key || key === "standard") await item.unsetFlag?.(MODULE_ID, ITEM_FLAGS.SHIELD_VARIANT);
  else await item.setFlag?.(MODULE_ID, ITEM_FLAGS.SHIELD_VARIANT, key);
}
