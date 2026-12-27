/* global foundry */
/**
 * The shared item baseline: the one place that answers "is this a thing?",
 * "can it be worn?" and "what does it weigh?" by reading the system's schema
 * rather than a per-module type list.
 */

import { MODULE_ID, FLAG_DISPLAY_NAME, FLAG_GEAR, VARIATION_TYPE, ANIMAL_TYPE } from "./constants.mjs";
import { WEAR_SLOTS, HAND_SLOTS, slotCapacity, ITEM_TYPE, PHYSICAL_ITEM_TYPES, ACTOR_TYPE, WIELDED_WEAPON, isNaturalMark } from "./vocab.mjs";
import { divideFill, joinFill } from "./fill-share.mjs";
import { containedInOf, isDescriptor, quantityOf, isStackable, stackSignature } from "./storage-logic.mjs";
import { getPath, setPath } from "./dotted-path.mjs";
import { nameSides, nameWith } from "./name-match.mjs";
import { copyIdFor, createCopyBeside } from "./stack-copy.mjs";
import { inGoodsTurn } from "./goods-turn.mjs";
import { keyedLanes } from "./lanes.mjs";

/* -------------------------------------------- */
/*  Accessors — one answer per question          */
/* -------------------------------------------- */

/** A stone is six `weight6` units. */
export const STONE = 6;

/**
 * Does this item have a cost and a weight — is it a THING, rather than a spell,
 * a language or a proficiency? Read from the schema, not a type list.
 */
export const isPhysical = (item) => Boolean(item?.system) && "cost" in item.system && "weight6" in item.system;

/** Can this item be worn or wielded? */
export const isEquippable = (item) => Boolean(item?.system) && "equipped" in item.system;

/** Is it worn or wielded right now? */
export const isEquipped = (item) => Boolean(item?.system?.equipped);

/**
 * Is this weapon a natural attack: its `naturalWeapon` flag names one
 * (`isNaturalMark`), not the wielded-weapon mark or nothing?
 */
export const isNaturalAttack = (item) => item?.type === ITEM_TYPE.weapon && isNaturalMark(item.flags?.[MODULE_ID]?.naturalWeapon);

/**
 * Whether an item is the creature's own body rather than something it carries:
 * a weapon the monster sheet marks as a natural weapon
 * (`flags["acks-extras"].naturalWeapon`), or, on a creature on the monster
 * chassis, a weapon that carries no mark and states no cost, since an imported
 * attack row carries no flag and taking it off a linked actor would strip the
 * creature's attack. A weapon marked as the wielded kind (`WIELDED_WEAPON`) is a
 * manufactured one the creature holds, whatever its cost: it is loot. Such an
 * item never becomes a card and is never taken off its owner.
 * @param {object | null | undefined} item
 * @param {{ownerType?: string | null}} [o] the owning actor's type
 */
export const isNaturalWeapon = (item, { ownerType = null } = {}) => {
  if (getPath(item, "type") !== "weapon") return false;
  const mark = getPath(item, `flags.${MODULE_ID}.naturalWeapon`);
  if (isNaturalMark(mark)) return true;
  const cost = Number(getPath(item, "system.cost"));
  return (ownerType === "monster" || ownerType === ANIMAL_TYPE) && mark !== WIELDED_WEAPON && (Number.isNaN(cost) || cost <= 0);
};

/**
 * Whether an item is the body of the creature holding it: a natural weapon of
 * an actor that is not a character. A character's own weapons are never its body.
 * @param {object | null | undefined} actor
 * @param {object | null | undefined} item
 */
export const isBodyWeapon = (actor, item) => {
  const type = getPath(actor, "type");
  return type !== ACTOR_TYPE.character && isNaturalWeapon(item, { ownerType: type });
};

/**
 * How many units one stated `weight6` covers. 1 for everything that does not
 * say otherwise, which is the arithmetic every item had before the field
 * existed.
 *
 * A bundle size below 1 is nonsense and would divide the weight away, so it
 * clamps; the value is a whole number of units because a fifth of an arrow is
 * not a thing you carry.
 */
export function bundleSizeOf(item) {
  const per = Number(gearOf(item).per);
  return Number.isFinite(per) && per >= 1 ? Math.floor(per) : 1;
}

/**
 * The units a kit row's count gives of `item`. A count of at least a whole
 * bundle is of the pieces (twenty arrows); a smaller one is of bundles (one
 * quiver). It counts what it names where the item has no bundle size.
 * @param {number | null | undefined} count
 * @param {unknown} item
 * @returns {number}
 */
export function unitsOfCount(count, item) {
  const stated = Math.max(1, Number(count) || 1);
  const per = bundleSizeOf(item);
  return stated >= per ? stated : stated * per;
}

/**
 * Is this currency — coin, or anything else the system types as money? The
 * one stackable whose weight is stated as how many make a stone rather than
 * as what one weighs.
 */
export const isCurrency = (item) => item?.type === ITEM_TYPE.money;

/**
 * How many units the item stands for, or null for one that carries no
 * quantity. A weapon and a suit of armour answer their quantity like any other
 * Physical Item: three swords are one row holding 3, and the one drawn from
 * them is a row holding 1. Whether a row may be divided or merged is
 * `isStackable`'s question. Read by the field's SHAPE, so coin and gear answer
 * through the same door, and an item copy saved before the system flattened
 * its quantity still answers.
 */
export function stackCountOf(item) {
  const q = quantityOf(item);
  if (!q) return null;
  return Number.isFinite(q.value) ? q.value : 0;
}

/** The rate the system weighs coin at once it has been read; `undefined` until then. */
let systemCoinRate;

/**
 * How many coins the SYSTEM counts to the stone, or null where it weighs none.
 *
 * The figure is the system's, so it is read off the system's own arithmetic —
 * `getTotalMoneyEncumbrance` is asked how heavy a purse of N coins is until
 * the smallest N it calls a stone is found — and never stated here. Read once
 * the actor class exists; an earlier call answers null and asks again later.
 */
export function systemCoinsPerStone() {
  if (systemCoinRate !== undefined) return systemCoinRate;
  const weigh = globalThis.CONFIG?.Actor?.documentClass?.prototype?.getTotalMoneyEncumbrance;
  if (typeof weigh !== "function") return null;
  const stonesFor = (count) => {
    try {
      const purse = [{ type: ITEM_TYPE.money, system: { quantity: count, quantitybank: 0, coppervalue: 1 } }];
      return Number(weigh.call({ items: purse })?.stone) || 0;
    } catch {
      return 0;
    }
  };
  // Halve between a count the system calls no stone and one it calls a stone.
  let none = 0;
  let stone = 2 ** 24;
  if (stonesFor(stone) < 1) return (systemCoinRate = null);
  while (stone - none > 1) {
    const mid = Math.floor((none + stone) / 2);
    if (stonesFor(mid) >= 1) stone = mid;
    else none = mid;
  }
  return (systemCoinRate = stone);
}

/**
 * How many of this currency weigh one stone, or null when nothing says. The
 * item's own declaration (`gear.perStone`) wins; a coin that declares none
 * weighs what the system weighs coin at. Null for anything that is not
 * currency — every other item states what ONE of it weighs.
 */
export function perStoneOf(item) {
  if (!isCurrency(item)) return null;
  const declared = gearOf(item).perStone;
  if (declared !== null && declared !== undefined && declared !== "") {
    const rate = Number(declared);
    if (Number.isFinite(rate) && rate > 0) return rate;
  }
  return systemCoinsPerStone();
}

/**
 * Effective weight in `weight6`, honouring quantity the way the system does:
 * every item that carries a quantity multiplies by it, a weapon and a suit of
 * armour included; one that carries none weighs what it states. A stated
 * weight covering a BUNDLE of units is counted once per whole bundle used
 * (CEILS, not divides) —
 * see docs/lib/DECISIONS.md, "A bundled good's weight and its count share a
 * denominator, and the size is printed".
 *
 * Currency is the other shape: its count over how many make a stone, a
 * FRACTION of a sixth and never rounded here — rounding belongs to whatever
 * prints the figure. Sum several rows through `sumWeight6`, which divides
 * once per rate.
 */
export function weight6Of(item) {
  if (isCurrency(item)) {
    const rate = perStoneOf(item);
    return rate ? ((stackCountOf(item) ?? 0) * STONE) / rate : 0;
  }
  if (!isPhysical(item)) return 0;
  const w = Number(item.system.weight6 ?? 0);
  const qty = stackCountOf(item);
  if (qty === null) return w;
  const per = bundleSizeOf(item);
  return per > 1 ? w * Math.ceil(qty / per) : w * qty;
}

/**
 * The weight of a set of items together, in `weight6`. Currency is summed by
 * COUNT per rate before the one division, so a purse split across many rows
 * weighs exactly what one stack of the same coins would; everything else adds
 * what `each` says of it.
 * @param {Iterable<Item>} items
 * @param {(item: Item) => number} [each] the per-item reading for what is not currency
 */
export function sumWeight6(items, each = weight6Of) {
  let sum = 0;
  const counts = new Map();
  for (const item of items ?? []) {
    const rate = perStoneOf(item);
    if (rate) counts.set(rate, (counts.get(rate) ?? 0) + (stackCountOf(item) ?? 0));
    else sum += each(item);
  }
  for (const [rate, count] of counts) sum += (count * STONE) / rate;
  return sum;
}

/**
 * What the system's `computeEncumbrance` adds to a character's load for this
 * one item: `weight6` times quantity for a Physical Item (gear, weapon, armour)
 * that is not clothing, with no bundle applied; nothing for clothing, coin or
 * any other type. Core owns the character encumbrance loop and cannot be
 * modified, so a bundle has to be corrected AFTER core has counted it; this is
 * the figure `encumbranceDelta6` corrects away. An item whose data carries no
 * quantity counts once, the schema's initial.
 */
export function coreWeight6Of(item) {
  if (!PHYSICAL_ITEM_TYPES.includes(item?.type) || isClothing(item)) return 0;
  return Number(item.system?.weight6 ?? 0) * (stackCountOf(item) ?? 1);
}

/** The same weight in stone, for display. */
export const weightStoneOf = (item) => weight6Of(item) / STONE;

/**
 * Is this clothing? The system's one sub-classification of the `item` type
 * (`system.subtype`), and the only place the schema distinguishes a tunic from
 * a coil of rope.
 */
export const isClothing = (item) => item?.type === ITEM_TYPE.item && item?.system?.subtype === "clothing";

/**
 * Is this item magic? The markets flag (`flags.acks-extras.markets.magic`) is
 * the one store: written by the Magic checkbox on the Details and Appearance
 * tabs, the importer, deals and purchases. A variation never makes an item
 * magic, whatever its kind or key. The answer is the same for a document and
 * for plain item data.
 */
export function isMagical(item) {
  return Boolean(item?.getFlag?.(MODULE_ID, "markets")?.magic ?? item?.flags?.[MODULE_ID]?.markets?.magic);
}

/** The feature's derivation of an apparent value, or null until one registers. */
let derivesApparent = null;

/**
 * Lets the feature that knows an item's mundane base and its variation prices
 * say what a magic item with no printed apparent value is taken to be worth
 * (`apparentValueOf`'s second source). Lib holds neither, so it asks.
 * @param {((item: Item|object) => number|null)|null} fn the derivation: the item in, gp or null out
 */
export function registerApparentDerivation(fn) {
  derivesApparent = typeof fn === "function" ? fn : null;
}

/**
 * What a magic item is taken to be worth at a glance, in gp. A figure stated or
 * printed comes first: the markets flag's `apparentValueGp` (read from the book
 * by the importer, or typed by hand) where it is a positive number. Where there
 * is none, the registered derivation answers (the mundane item's value plus the
 * variation's, `registerApparentDerivation`), and with none registered, or one
 * that cannot read both parts, the answer is null. Null is the absence of a
 * figure, never a worth of zero; a caller that needs a number says what it falls
 * back to. A document or plain item data alike.
 * @param {Item|object} item
 * @param {object} [options]
 * @param {boolean} [options.derive] false asks for the stated or printed figure alone
 * @returns {number|null}
 */
export function apparentValueOf(item, { derive = true } = {}) {
  const raw = (item?.getFlag?.(MODULE_ID, "markets") ?? item?.flags?.[MODULE_ID]?.markets)?.apparentValueGp;
  const stated = raw == null || raw === "" ? NaN : Number(raw);
  if (Number.isFinite(stated) && stated > 0) return stated;
  if (!derive || !derivesApparent) return null;
  const derived = Number(derivesApparent(item));
  return Number.isFinite(derived) && derived > 0 ? derived : null;
}

/**
 * The kind of a magic item: `weapon` or `armor` for a core weapon or suit of
 * armour (the item's own type says so, so the flag never restates it), else the
 * markets flag's `kind` (`potion`, `scroll`), else `misc`. The one reader of the
 * default: the magic panel's Kind control and every identification method that
 * gates on a kind read it, so an item whose kind was never set is `misc` to both.
 * Reads a document or plain item data alike.
 * @param {Item|object} item
 * @returns {string}
 */
export function magicKindOf(item) {
  if (item?.type === ITEM_TYPE.weapon) return "weapon";
  if (item?.type === ITEM_TYPE.armor) return "armor";
  const stored = (item?.getFlag?.(MODULE_ID, "markets") ?? item?.flags?.[MODULE_ID]?.markets)?.kind;
  return typeof stored === "string" && stored && stored !== "weapon" && stored !== "armor" ? stored : "misc";
}

/**
 * What a viewer knows of an item's magic. `magical` is the truth (`isMagical`).
 * `detected` is the item's `flags.acks-extras.markets.detected` mark, true when
 * the key is absent, so only an item marked `false` (by a treasure deal or by a
 * Judge, `toggleDetected`) ever hides anything. `identified` is the markets
 * identification state (`none`, `partial`, `full`). `known` is whether the
 * viewer may be told the item is magic at all: it is magical and either the
 * viewer is a Judge or it is detected. Every writer that raises `identified`
 * past `none` goes through `markIdentified`, which marks the item detected in
 * the same write; a Judge's `toggleDetected` afterwards is the one write that
 * leaves an identified item undetected. Display code gates on `known`;
 * enforcement keeps reading `isMagical`.
 * @param {Item.Stored} item
 * @param {{isGM?: boolean}} [viewer] defaults to the current user's seat
 * @returns {{magical: boolean, detected: boolean, identified: "none"|"partial"|"full", known: boolean}}
 */
export function magicKnowledge(item, { isGM = Boolean(globalThis.game?.user?.isGM) } = {}) {
  const magical = isMagical(item);
  const flag = item?.getFlag?.(MODULE_ID, "markets") ?? item?.flags?.[MODULE_ID]?.markets ?? {};
  const detected = flag.detected !== false;
  const identified = flag.identified === "partial" || flag.identified === "full" ? flag.identified : "none";
  return { magical, detected, identified, known: magical && (isGM || detected) };
}

/**
 * The markets flag after an item's identification state is set to `state`.
 * Raising it past `none` marks an undetected item detected (an item whose
 * magic is being identified is one its holders know is magic), and a full
 * identification of a cursed item marks the curse known (`curseKnown`), so
 * both rules live in this one write. Every other key is carried unchanged,
 * and neither `detected` nor `curseKnown` is written where nothing calls for
 * it. Returns a new object.
 * @param {object} flag the item's current markets flag
 * @param {"none"|"partial"|"full"} state
 */
export function markIdentified(flag, state) {
  const next = { ...flag, identified: state };
  if (state !== "none" && flag?.detected === false) next.detected = true;
  if (state === "full" && flag?.cursed === true) next.curseKnown = true;
  return next;
}

/**
 * What a viewer knows of an item's curse. A curse is a Judge's knowledge mark,
 * never an effect the module applies: `cursed` is the item's
 * `flags.acks-extras.markets.cursed` (the truth, false when absent), and
 * `curseKnown` is whether the players have been told, set by a full
 * identification (`markIdentified`) or by the Judge (`toggleCurseKnown`).
 * `showCurse` is whether this viewer may be shown the item as cursed: it is
 * cursed and the viewer is a Judge or the curse is known. Display code (the
 * item sheet, a treasure card's face) gates on `showCurse`. The mark counts
 * only on a magical item (`isMagical`), since the Judge's controls live on the
 * magic block and vanish with it.
 * @param {Item} item
 * @param {{isGM?: boolean}} [viewer] defaults to the current user's seat
 * @returns {{cursed: boolean, curseKnown: boolean, showCurse: boolean}}
 */
export function curseKnowledge(item, { isGM = Boolean(globalThis.game?.user?.isGM) } = {}) {
  const flag = item?.getFlag?.(MODULE_ID, "markets") ?? item?.flags?.[MODULE_ID]?.markets ?? {};
  const cursed = flag.cursed === true && isMagical(item);
  const curseKnown = flag.curseKnown === true;
  return { cursed, curseKnown, showCurse: cursed && (isGM || curseKnown) };
}

/**
 * The markets flag after a Judge's click on the Detected control. The control
 * reads an absent key as detected, so the click turns it off and writes `false`;
 * any other state is switched to its opposite. Every other key, `identified`
 * included, is carried unchanged. Returns a new object.
 * @param {object} flag the item's current markets flag
 */
export function toggleDetected(flag) {
  return { ...flag, detected: flag?.detected === false };
}

/**
 * The markets flag after a Judge's click on the Cursed control: an absent or
 * false mark is set, a true one cleared. Clearing it also clears `curseKnown`,
 * so a curse ticked again later is not shown to the players at once. Every
 * other key is carried unchanged. Returns a new object.
 * @param {object} flag the item's current markets flag
 */
export function toggleCursed(flag) {
  if (flag?.cursed === true) return { ...flag, cursed: false, curseKnown: false };
  return { ...flag, cursed: true };
}

/**
 * The markets flag after a Judge's click on the Curse known control: the
 * players are told the item is cursed, or no longer told. Every other key,
 * `cursed` included, is carried unchanged. Returns a new object.
 * @param {object} flag the item's current markets flag
 */
export function toggleCurseKnown(flag) {
  return { ...flag, curseKnown: flag?.curseKnown !== true };
}

/** Every ammunition name RAW recognises, across all three launcher families. */
const AMMO_NAME = /arrow|bolt|quarrel|bullet|sling\s*stone|shot/i;

/**
 * Is this item a stack of ammunition? The schema has no ammo sub-type, so this
 * reads the name — the same basis the per-launcher patterns in the equipment
 * feature's `ammo.mjs` use, kept here because more than one feature asks.
 */
export const isAmmoItem = (item) => AMMO_NAME.test(item?.name ?? "");

/**
 * What this item contributes to encumbrance, in `weight6`: its weight, with
 * clothing excluded the way core's `computeEncumbrance` excludes it. Coin
 * weighs here like anything else — the whole purse, part-stones included.
 */
export const encumbering6 = (item) => (isClothing(item) ? 0 : weight6Of(item));

/**
 * Every physical item on an actor. The one place a module should ask "what is
 * this actor carrying" rather than filtering on a type list of its own.
 */
export function physicalItems(actor) {
  return actor?.items?.filter(isPhysical) ?? [];
}

/**
 * Does a stack have anything left? An item whose data carries no quantity is a
 * single thing and always answers yes; a quantity of none, a weapon's included,
 * answers no.
 */
export const hasStock = (item) => (stackCountOf(item) ?? 1) > 0;

/**
 * Does a variation that moves a figure sit inside this item? A copy made from
 * the item's data gets none of them, and the recompute of its fields would strip
 * the bonus they baked in, so a row that holds one is never divided or split. A
 * printed description (`isDescriptor`) is not one: a divided part takes a copy
 * (`descriptorsFor`).
 */
export const holdsVariation = (item) => contentsIn(item).some((v) => v.type === VARIATION_TYPE && !isDescriptor(v));

/**
 * The printed descriptions inside a row, as the data of copies to go inside the
 * part divided off it.
 * @param {Item.Stored} item the row divided
 * @returns {(id: string) => Item.CreateData[]} the rows to create, given the part's id
 */
export function descriptorsFor(item) {
  const told = contentsIn(item).filter(isDescriptor).map((v) => v.toObject());
  return (id) => told.map(({ _id, ...row }) => ({
    ...row,
    flags: { ...row.flags, [MODULE_ID]: { ...row.flags[MODULE_ID], containedIn: id } },
  }));
}

/**
 * What a class kit's page calls this item, or "" where nothing inside it says.
 * @param {Item.Stored} item
 * @returns {string}
 */
export const descriptionOf = (item) => contentsIn(item).filter((v) => isDescriptor(v) && !Reflect.get(v.system, "hidden")).map((v) => v.name).join(", ");

/**
 * The variations an item's name takes in. Left out are one the players are not
 * shown, whoever asks (a card is read by all), and one the name already says.
 * @param {Item.Stored} item
 * @returns {import("./name-match.mjs").NamePart[]}
 */
function partsOf(item) {
  const name = item.name.toLowerCase();
  return contentsIn(item)
    .filter((v) => v.type === VARIATION_TYPE && !Reflect.get(v.system, "hidden") && !name.includes(v.name.toLowerCase()))
    .map((v) => ({ name: v.name, affix: String(Reflect.get(v.system, "affix") ?? "") }));
}

/**
 * The name an item's owner gave it, or "".
 * @param {Item.Stored} item
 * @returns {string}
 */
export function ownNameOf(item) {
  const own = getPath(item, `flags.${MODULE_ID}.${FLAG_DISPLAY_NAME}`);
  return typeof own === "string" ? own.trim() : "";
}

/**
 * The name an item's variations make of its own.
 * @param {Item.Stored} item
 * @returns {string}
 */
export const madeName = (item) => nameWith(item.name, partsOf(item));

/**
 * An item's name in three, for a row that sets the variations' words apart: the owner's name whole, where there is one.
 * @param {Item.Stored} item
 * @returns {{before: string, name: string, after: string}}
 */
export function shownName(item) {
  const own = ownNameOf(item);
  return own ? { before: "", name: own, after: "" } : { name: item.name, ...nameSides(partsOf(item)) };
}

/**
 * What an item is called where it is referred to: the name its owner gave it, else the one its variations make.
 * @param {unknown} thing an item, or nothing
 * @returns {string} "" for no item
 */
export function referredName(thing) {
  const item = /** @type {Item.Stored | null | undefined} */ (thing);
  return item?.name ? ownNameOf(item) || madeName(item) : "";
}

/**
 * What a row is described as: its descriptions' names in order, or null where anything else is stored inside it.
 * @param {Item.Stored} item
 * @returns {string | null}
 */
const toldOf = (item) => {
  const inside = contentsIn(item);
  return inside.every(isDescriptor) ? JSON.stringify(inside.map((v) => v.name).toSorted((a, b) => a.localeCompare(b))) : null;
};

/**
 * May two rows of one thing become one: nothing stored inside either but the same printed descriptions, and one owner's name?
 * @param {Item.Stored} a
 * @param {Item.Stored} b
 * @returns {boolean}
 */
export function sameDescription(a, b) {
  const told = toldOf(a);
  return told !== null && told === toldOf(b) && ownNameOf(a) === ownNameOf(b);
}

/**
 * Delete a row whose count another row took, with the descriptions inside it.
 * @param {Item.Stored} item
 * @returns {Promise<void>}
 */
export async function deleteDescribed(item) {
  const told = contentsIn(item).filter(isDescriptor).map((v) => v.id);
  if (told.length && item.parent) await item.parent.deleteEmbeddedDocuments("Item", [item.id, ...told]);
  else await item.delete();
}

/**
 * Can this row be divided at all? A holder that can take a new row beside it,
 * a stackable row (`isStackable`) holding more than one, and no variation
 * document stored inside it (`holdsVariation`).
 */
export function canDivide(item) {
  const q = quantityOf(item);
  if (!q || !isStackable(item) || !(q.value > 1) || !item?.parent?.createEmbeddedDocuments) return false;
  return !holdsVariation(item);
}

/**
 * Divide `count` off a stack into a row of its own beside it — the same
 * thing, in the same container, under the same owner — and leave the rest
 * where it was, what the stack holds shared between them (`divideFill`). The copy is made before the stack is reduced, so a divide cut
 * short leaves a duplicate and never a loss; a reduce that is refused or throws
 * deletes the copy again. Nothing is written unless the row can be divided
 * (`canDivide`) and the count falls strictly inside the stack.
 *
 * The copy's id is derived from the state read (`copyIdFor`) and created with
 * `keepId`, so two seats dividing one stack in the same moment make one copy:
 * the server refuses the second create, and that seat resolves to null and
 * writes nothing, the other seat's divide standing. The stack is read and
 * written in the goods turn (`inGoodsTurn`), so this is never called from
 * inside one.
 * @param {Item.Stored} item the stack
 * @param {number} count how many go to the new row
 * @param {{also?: object}} [opts] `also` is a pending change to the stack
 *   itself, written in the same update that reduces it, so the row the caller
 *   holds ends up reduced and changed in one write
 * @returns {Promise<Item.Stored|null>} the new row, or null when nothing was divided
 */
export function divideStack(item, count, { also = null } = {}) {
  return inGoodsTurn(() => divideNow(item, count, also));
}

/**
 * `divideStack`, inside its goods turn.
 * @param {Item.Stored} item
 * @param {unknown} count
 * @param {object | null} also
 * @returns {Promise<Item.Stored | null>}
 */
async function divideNow(item, count, also) {
  const q = quantityOf(item);
  const take = Math.floor(Number(count));
  if (!canDivide(item) || !(take > 0) || !(take < q.value)) return null;
  const copy = item.toObject();
  delete copy._id;
  foundry.utils.setProperty(copy, q.path, take);
  const kept = { [q.path]: q.value - take, ...divideFill(copy, take, q.value) };
  if (copy.system && "quantitybank" in copy.system) copy.system.quantitybank = 0;
  if (copy.flags[MODULE_ID]?.[FLAG_GEAR]?.wornAt) copy.flags[MODULE_ID][FLAG_GEAR].wornAt = "";
  const made = await createCopyBeside(item, copy, copyIdFor(item, q.value), descriptorsFor(item));
  if (!made) return null;
  // A pending change is the expanded object a hook was handed, so what the
  // stack keeps joins it as nested keys; with none, that is the whole write.
  const write = also ? Object.entries(kept).reduce((change, [path, n]) => setPath(change, path, n), foundry.utils.deepClone(also)) : kept;
  let reduced;
  try {
    reduced = await item.update(write);
  } catch (error) {
    await deleteDescribed(made);
    throw error;
  }
  if (!reduced) {
    await deleteDescribed(made);
    return null;
  }
  return made;
}

/**
 * Join `item` into `onto`, another row of the same thing on the same holder —
 * `divideStack` undone. Two rows are one thing when they share a stack
 * signature (coin by its kind, anything else by the whole document but its
 * count), an owner and a container; a null signature is no row's twin. Neither
 * row may hold anything but the same printed descriptions (`sameDescription`): a
 * document stored inside a row would be left pointing at one that is gone or
 * that now holds more than it described. `onto` takes
 * the count before `item` is removed, so a join cut short leaves a duplicate
 * and never a loss. A coin row still carrying a balance in the system's banked
 * field is emptied and kept, as `emptyMoneyDeletes` keeps one. Both rows must
 * still be on the holder when the join starts: a row another write has already
 * removed is never raised or deleted again. That check sees only what has
 * already landed, so a caller outside the holder's turn can still race a fold
 * that is mid-write; a caller outside a turn joins through `joinInTurn`. Called
 * from inside a turn (`oneAtATime`), as `foldIntoRest` calls it, it needs no
 * more. The counts are read and written in the goods turn (`inGoodsTurn`), so
 * this is never called from inside that one.
 * @returns {Promise<Item|null>} `onto`, or null when the two are not one thing
 *   or either row is gone
 */
export function joinStacks(item, onto) {
  return inGoodsTurn(() => joinNow(item, onto));
}

/** `joinStacks`, inside its goods turn. */
async function joinNow(item, onto) {
  const holder = item?.parent;
  if (!holder || onto?.parent !== holder || item.id === onto.id) return null;
  if (holder.items?.get && (!holder.items.get(item.id) || !holder.items.get(onto.id))) return null;
  const from = item.toObject();
  const into = onto.toObject();
  const q = quantityOf(from);
  const target = quantityOf(into);
  const signature = stackSignature(from, { byOwner: true });
  if (!q || !target || signature === null || signature !== stackSignature(into, { byOwner: true })) return null;
  if ((containedInOf(from) || null) !== (containedInOf(into) || null)) return null;
  const poured = joinFill(into, from);
  if (!poured || !sameDescription(item, onto)) return null;
  await onto.update({ [target.path]: target.value + q.value, ...poured });
  if (Number(from.system?.quantitybank) > 0) await item.update({ [q.path]: 0 });
  else await deleteDescribed(item);
  return onto;
}

/**
 * Join `item` into `onto` (`joinStacks`) in the holder's turn (`oneAtATime`),
 * after every fold and divide already queued on that holder. The two rows are
 * looked up again by id when the turn comes, and the join is made only if both
 * are still there: an unequip's fold queued before the call may already have
 * joined one into the other. This is the way for a caller outside a turn, such
 * as a sheet's drop, to join two rows. A task inside a turn calls `joinStacks`
 * directly, since waiting on a turn from inside one never resolves.
 * @param {Item.Stored} item the row to join
 * @param {Item.Stored} onto the row that takes its count
 * @returns {Promise<Item|null>} what `joinStacks` resolves to, or null when
 *   either row was gone by its turn
 */
export function joinInTurn(item, onto) {
  const holder = item?.parent;
  if (!holder?.items?.get) return Promise.resolve(null);
  return oneAtATime(holder, async () => {
    const [from, into] = [holder.items.get(item.id), holder.items.get(onto?.id)];
    return from && into ? joinStacks(from, into) : null;
  });
}

/**
 * Fold a row that has just come out of use back into the stack it left: the
 * first resting row on the same holder that is one thing with it (an equal
 * `stackSignature` by owner, the same container, the same description inside)
 * joins into `item` through `joinStacks`, so the row the user handled keeps its
 * id and the count rises before the other row is removed. A row still in use,
 * thrown away or a container has a null signature and folds nothing. Folds on
 * one holder run one at a time (`oneAtATime`), each choosing its partner when
 * its turn comes: two identical rows taken out of use together would otherwise
 * each pick the other and delete both.
 * @param {Item.Stored} item the row just taken out of use
 * @returns {Promise<Item.Stored|null>} `item`, or null when nothing folded
 */
export function foldIntoRest(item) {
  if (!item?.parent?.items) return Promise.resolve(null);
  return oneAtATime(item.parent, async () => {
    const items = item.parent.items;
    if (items.get && !items.get(item.id)) return null; // folded away by an earlier turn
    const signature = stackSignature(item.toObject(), { byOwner: true });
    if (signature === null) return null;
    const rest = items.find((i) => i.id !== item.id && stackSignature(i.toObject(), { byOwner: true }) === signature && (stackCountOf(i) ?? 0) > 0 && joinFill(item, i) !== null && sameDescription(i, item));
    return rest ? joinStacks(rest, item) : null;
  });
}

/** The holders' queues: one task at a time on each holder. */
const turns = keyedLanes();

/**
 * Run `task` after every task already queued for `holder` has finished, whether
 * it succeeded or threw. Writes that divide a stack or fold two rows read the
 * holder's rows before an await and write after it, so two of them in flight on
 * one holder would act on rows the other is changing. The caller re-reads
 * whatever it depends on inside `task`, which is when it is that caller's turn.
 * @param {Actor} holder the document whose rows the task reads and writes
 * @param {() => Promise<*>} task
 * @returns {Promise<*>} the task's own result
 */
export function oneAtATime(holder, task) {
  return turns(holder, task);
}

/**
 * The item this actor is carrying whose NAME matches, or null — the one
 * answer to "have they got a pole / a torch / a quill". Only PHYSICAL items
 * count (a proficiency named "Mapping" is never mistaken for the mapper's
 * kit), and an empty stack reads as not carried.
 */
export function findCarried(actor, pattern) {
  return actor?.items?.find((i) => isPhysical(i) && pattern.test(i.name ?? "") && hasStock(i)) ?? null;
}

/** Whether `findCarried` finds anything — the predicate form. */
export const carriesItem = (actor, pattern) => findCarried(actor, pattern) !== null;

/** Everything the actor currently has worn or wielded. */
export function equippedItems(actor) {
  return actor?.items?.filter((i) => isEquippable(i) && isEquipped(i)) ?? [];
}

/**
 * Set (or clear) an item's equipped state, if it has one.
 * @returns {Promise<boolean>} whether anything was written
 */
export async function setEquipped(item, equipped = true) {
  if (!isEquippable(item) || Boolean(item.system.equipped) === Boolean(equipped)) return false;
  await item.update({ "system.equipped": Boolean(equipped) });
  return true;
}

/* -------------------------------------------- */
/*  Goods — the things you can put somewhere     */
/* -------------------------------------------- */

/**
 * Is this a thing that can be carried, stowed, stored or handed over?
 * `isPhysical` alone cannot answer it: `money` has no `cost`/`weight6` and so
 * fails the schema probe while obviously being goods. `bundle` is excluded —
 * it holds uuid references rather than being a thing.
 */
export const isGoods = (item) => isPhysical(item) || item?.type === ITEM_TYPE.money;

/**
 * Goods a container can hold. The same question as `isGoods` — kept as its own
 * name because the container code asks it about a candidate and reads better
 * for it, not because the answer differs.
 */
export const isStowable = isGoods;

/* -------------------------------------------- */
/*  Wear — where a piece of gear sits            */
/* -------------------------------------------- */

/** An item's stored gear model, as a plain object. Never null. */
export function gearOf(item) {
  const flags = item?.getFlag?.(MODULE_ID, FLAG_GEAR) ?? item?.flags?.[MODULE_ID]?.[FLAG_GEAR];
  return flags ?? {};
}

/**
 * The slots this item may occupy — declared only. Unknown keys are dropped, so
 * a stale or hand-edited flag degrades to "fewer slots", never to a slot the
 * sheet cannot draw. Callers wanting slots INFERRED from a core type layer
 * that on top; this declaration always wins.
 */
export function slotsOf(item) {
  const declared = gearOf(item).slots;
  return Array.isArray(declared) ? declared.filter((s) => s in WEAR_SLOTS) : [];
}

/**
 * Has anyone declared where this item sits, as opposed to declaring that it
 * sits NOWHERE? `slotsOf` cannot tell the two apart (both are an empty list).
 * Every name-heuristic fallback gates on
 * this, never on `slotsOf(item).length`.
 */
export const declaresSlots = (item) => Array.isArray(gearOf(item).slots);

/**
 * Can this be worn or wielded at all? Core says yes for anything carrying its
 * `equipped` field (`weapon`, `armor`); a declared slot says yes for
 * everything core forgot. An item with neither is plain goods.
 */
export const isWearable = (item) => isEquippable(item) || slotsOf(item).length > 0;

/** The feature's reading of an undeclared item's places, and how it puts one there. */
let wearInference = null;

/**
 * Lets a feature answer for gear nobody annotated: `slots` reads the places
 * an item that declares none may be worn, `wear` puts it in one and records
 * the declaration it was worn under. Lib cannot read an item's name for its
 * slot, so a surface drawn here offers nothing for such an item until a
 * feature registers.
 * @param {{slots: (item: Item) => string[], wear: (item: Item, slot: string) => Promise<boolean>}|null} ops
 */
export function registerWearInference(ops) {
  wearInference = ops ?? null;
}

/**
 * The places an item may be worn: its declaration where it has one, else the
 * registered inference's reading. A declaration of nowhere stays nowhere.
 */
export function wearableSlotsOf(item) {
  if (declaresSlots(item)) return slotsOf(item);
  return (wearInference?.slots(item) ?? []).filter((s) => s in WEAR_SLOTS);
}

/** Can it be worn, counting places the registered inference reads? */
export const canWear = (item) => isEquippable(item) || wearableSlotsOf(item).length > 0;

/**
 * Put an item in a slot as `setWorn` does, except that an undeclared plain
 * item goes through the registered inference, which records the slot it was
 * worn under.
 * @returns {Promise<boolean>} whether anything was written
 */
export async function wearAt(item, slot) {
  if (wearInference && item && slot && !isEquippable(item) && !declaresSlots(item)) return wearInference.wear(item, slot);
  return setWorn(item, slot);
}

/**
 * Is it worn or wielded right now? READ THROUGH HERE, never off one store.
 */
export function isWorn(item) {
  if (isEquippable(item)) return Boolean(item.system.equipped);
  return Boolean(gearOf(item).wornAt);
}

/**
 * Is this armour item a shield?
 *
 * Read from core's `system.type`, which carries the armour ladder plus `shield`.
 */
export function isShield(item) {
  return item?.system?.type === "shield";
}

/**
 * Which slot it occupies now, or null. Only ever a slot the item declares: a
 * `wornAt` left behind by an edit that removed the slot reads as not worn there
 * rather than as worn somewhere impossible. A weapon is worn only in a hand: a
 * place outside them is where it hangs undrawn (`sheathedSlotOf`).
 */
export function wornSlotOf(item) {
  const at = gearOf(item).wornAt;
  if (item?.type === ITEM_TYPE.weapon && !HAND_SLOTS.includes(at)) return null;
  return at && slotsOf(item).includes(at) ? at : null;
}

/**
 * Where an undrawn weapon hangs, or null: a weapon's `wornAt` names a place
 * outside the hands, and `system.equipped` is false. The place is remembered
 * while the weapon is drawn (`wornAt` stays) and is not an occupied place then,
 * so a drawn weapon answers null. A weapon that declares its slots hangs only
 * where it declares; one that declares none hangs anywhere. `isWorn` stays the
 * drawn answer (`system.equipped`) and a sheathed weapon is not worn by it.
 */
export function sheathedSlotOf(item) {
  if (item?.type !== ITEM_TYPE.weapon || item.system?.equipped) return null;
  const at = gearOf(item).wornAt;
  if (!at || !(at in WEAR_SLOTS) || HAND_SLOTS.includes(at)) return null;
  return declaresSlots(item) && !slotsOf(item).includes(at) ? null : at;
}

/**
 * Put an item in a slot, or take it off with `null`. Writes to whichever store
 * the item's type uses, so callers never branch. A slot the item does not
 * declare is refused rather than stored; core-equippable types keep answering
 * through `system.equipped` but still record a declared slot, because
 * "equipped" cannot say whether a shield is in the hand or on the back.
 *
 * @param {Item} item
 * @param {string|null} slot a WEAR_SLOTS key, or null to remove
 * @returns {Promise<boolean>} whether anything was written
 */
export async function setWorn(item, slot = null) {
  const update = wornChange(item, slot);
  if (!update) return false;
  await item.update(update);
  return true;
}

/**
 * The change `setWorn` writes, for a caller that writes several items at once.
 * @param {Item.Stored | null | undefined} item
 * @param {string | null} slot
 * @returns {Record<string, unknown> | null} null where the slot is refused or nothing changes
 */
export function wornChange(item, slot) {
  if (!item) return null;
  // Core-equippable types are never refused for an undeclared slot: they have
  // no slot to be wrong about, and every imported one arrives undeclared.
  if (slot !== null && slotsOf(item).length && !slotsOf(item).includes(slot)) return null;
  if (slot !== null && !slotsOf(item).length && !isEquippable(item)) return null;

  /** @type {Record<string, unknown>} */
  const update = {};
  if (isEquippable(item) && Boolean(item.system.equipped) !== (slot !== null)) update["system.equipped"] = slot !== null;
  // A core-equippable item with no declared slots has no place to record, but
  // taking it off still forgets a place a sheathed weapon remembered.
  const current = gearOf(item).wornAt || "";
  if ((slotsOf(item).length || (slot === null && isEquippable(item))) && current !== (slot ?? "")) {
    update[`flags.${MODULE_ID}.${FLAG_GEAR}.wornAt`] = slot ?? "";
  }
  return Object.keys(update).length ? update : null;
}

/* -------------------------------------------- */
/*  Capacity — what a thing can hold             */
/* -------------------------------------------- */

/**
 * How much this item holds, in STONE, or `null` when it states no capacity.
 * Null is not "holds nothing": an item that declares `gear.holds` is a
 * container whose size is not imported (`holdsGear`). Capacity
 * is a property of GEAR, not of a category called containers. Reads the gear model first and the
 * container record second, so an item carrying only that record still answers.
 */
export function capacityOf(item) {
  const declared = gearOf(item).capacity;
  if (Number.isFinite(declared)) return Number(declared);
  const legacy = item?.getFlag?.(MODULE_ID, "container")?.capacity ?? item?.flags?.[MODULE_ID]?.container?.capacity;
  return Number.isFinite(legacy) ? Number(legacy) : null;
}

/**
 * Can gear be put inside this at all? A stated capacity says so, and so does a
 * `gear.holds` declaration with none: that container takes gear with no limit,
 * and a surface leaves its capacity blank (`capacityStated`).
 */
export const holdsGear = (item) => capacityOf(item) !== null || gearOf(item).holds === true;

/** Does this container state how much it holds? False for one that only declares it holds. */
export const capacityStated = (item) => capacityOf(item) !== null;

/**
 * The weight of ordinary equipment a harness relieves its wearer of, in
 * stone, or `null` when the item does not state one — read from the item
 * (the annotate pass or its sheet), never from a constant here.
 */
export function reliefOf(item) {
  const declared = gearOf(item).relief;
  return Number.isFinite(declared) ? Number(declared) : null;
}

/* --- Containment READS. The stow/unstow writes and their warnings stay in the
 * equipment feature; the relation itself is one flag, and the capacity
 * primitive has to read it from lib — same promotion capacityOf took. --- */

/** The container item id this item is stored inside, if any. */
export function containedIn(item) {
  return item?.getFlag?.(MODULE_ID, "containedIn") ?? item?.flags?.[MODULE_ID]?.containedIn ?? null;
}

/**
 * The collection an item's contents would live in.
 *
 * Containment points at a SIBLING by id, so what counts as a sibling depends on
 * where the container is: an actor's own items for carried gear, the world's
 * Items directory for a loose one. A compendium item has neither — its pack is
 * not loaded — so it holds nothing until it is imported, which is the honest
 * answer rather than an empty list pretending to be complete.
 */
export function siblingsOf(item) {
  if (item?.parent?.items) return item.parent.items;
  if (item?.pack) return null;
  return globalThis.game?.items ?? null;
}

/**
 * Items stored directly inside a container.
 *
 * Takes the container's OWNER — an actor, or any collection of items — because
 * a container need not be carried by anyone. Passing the container item itself
 * asks `siblingsOf` where to look, which is what callers holding only the
 * container should do.
 * @param {unknown} owner
 * @param {unknown} containerId
 * @returns {Item.Stored[]}
 */
export function contentsOf(owner, containerId) {
  const items = owner?.items ?? (typeof owner?.filter === "function" ? owner : null);
  return /** @type {Item.Stored[]} */ (items?.filter((i) => containedIn(i) === containerId) ?? []);
}

/**
 * Everything contained in this item, wherever the item happens to live.
 * @type {(item: {id?: string | null} | null | undefined) => Item.Stored[]}
 */
export const contentsIn = (item) => (item?.id ? contentsOf(siblingsOf(item), item.id) : []);

/**
 * A thing gear can go inside: declared capacity, or the container
 * record (which may state no capacity and still contain).
 */
export const isContainer = (item) =>
  holdsGear(item) || Boolean(item?.getFlag?.(MODULE_ID, "container") ?? item?.flags?.[MODULE_ID]?.container);

/**
 * Is the container locked AND still shut? Two fields rather than one. The lock's writes stay in the
 * equipment feature; the read is here because what a lock shuts in is asked
 * by more than that feature (coin inside a shut container is not spent).
 */
export function isLocked(item) {
  const record = item?.getFlag?.(MODULE_ID, "container") ?? item?.flags?.[MODULE_ID]?.container ?? null;
  return Boolean(record?.locked) && !record?.opened;
}

/**
 * Is what this container holds out of reach — shut by its own lock, or inside
 * a container that is? The walk is bounded by the sibling count, so a pointer
 * loop in the data ends.
 */
export function isShutAway(container, siblings = siblingsOf(container)) {
  let cursor = container;
  for (let guard = (siblings?.size ?? 0) + 1; cursor && guard > 0; guard--) {
    if (isLocked(cursor)) return true;
    const parent = containedIn(cursor);
    cursor = parent ? (siblings?.get?.(parent) ?? null) : null;
  }
  return false;
}

/** Total weight6 of a container's contents (one level; nesting recurses). */
export function contentsWeight6(actor, containerId, seen = new Set()) {
  if (seen.has(containerId)) return 0; // guard against a container inside itself
  seen.add(containerId);
  const inside = contentsOf(actor, containerId);
  return inside.reduce((sum, i) => sum + (isContainer(i) ? contentsWeight6(actor, i.id, seen) : 0), sumWeight6(inside));
}

/**
 * Everything the actor has in a given slot, by the wear declaration. A weapon
 * or a shield is placed by the equipment feature's resolver instead, so a
 * caller holding that answer passes its own list to `slotUse`.
 */
export function itemsInSlot(actor, slot) {
  return actor?.items?.filter((i) => wornSlotOf(i) === slot || sheathedSlotOf(i) === slot) ?? [];
}

/**
 * How a place is occupied. Two counts cap two different things — a form's
 * MAGIC-item cap (`slotCapacity`) and the body's one-of-what-core-can-equip
 * cap; clothing and plain gear count against neither. A full magic count is a state rather than a refused write, so
 * what it MEANS is the caller's to decide.
 * @param {string} slot a wear-slot key
 * @param {Item.Stored[]} items what is at that place, as the caller resolved it
 * @param {{viewer?: {isGM?: boolean}, actor?: unknown}} [opts] `actor` is the one whose stored figures an imported place reads; with a `viewer`, `magic` and `used`
 *   count only the magic that viewer knows (`magicKnowledge`), and `full` is
 *   read against that same count, so a place never reads full beside a badge
 *   that is under the cap; without a `viewer` every count is the truth
 * @returns {{equip:number, magic:number, cap:number | null, used:number, full:boolean}}
 *   `cap` the magic capacity (Infinity when uncapped, null while an imported
 *   figure is not read); `used` the larger of the two counts, for a badge;
 *   `full` when either rule is broken, and never while `cap` is null
 */
export function slotUse(slot, items, { viewer, actor } = {}) {
  const cap = slotCapacity(slot, actor);
  // A sheathed weapon hangs at its place without being equipped: it is magic
  // there if it is magic, and not one more thing the body wears.
  const equip = items.filter((i) => isEquippable(i) && i.system.equipped).length;
  const magic = viewer ? items.filter((i) => magicKnowledge(i, viewer).known).length : items.filter(isMagical).length;
  const full = cap !== null && (magic > cap || (cap !== Infinity && equip > 1));
  return { equip, magic, cap, used: Math.max(equip, magic), full };
}

/** Is the slot carrying more than it can, by either rule? */
export const slotOverfilled = (actor, slot) => slotUse(slot, itemsInSlot(actor, slot), { actor }).full;
