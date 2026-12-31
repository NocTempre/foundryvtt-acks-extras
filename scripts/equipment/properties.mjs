/* global game */
/**
 * ITEM PROPERTY LAYERS — one baseline, recomputed.
 *
 * Masterwork (RR p159), a scavenged condition (RR p160), the rungs a named item
 * has unlocked (JJ p399) and every other variation an item holds express
 * themselves in the SAME core fields: `system.bonus.attack`,
 * `system.bonus.damage`, `system.ac.value`, `system.weight6`. So there is
 * exactly ONE snapshot, `flags.acks-extras.pristine`, captured the first time
 * any layer is applied, and every change RECOMPUTES the fields from it:
 *
 *     pristine → + scavenged → − item loss → + named → + variations → written to the item
 *
 * Applying or clearing one layer recomputes from the baseline, so a removal
 * takes only its own share, in any order. Clearing the last layer restores the
 * pristine values exactly and drops the snapshot. The damage formula is the
 * weapon's own die and no layer writes it: the flat damage the layers sum goes
 * to the system's `bonus.damage`, which core adds to the throw as the weapon's
 * own row.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { MASTERWORK } from "./config.mjs";
import { provenanceTip, sourceOf } from "./printed-layers.mjs";
import { unlockedBonuses } from "./overlays/named.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { sumDeltas, entryOf, definitionFrom, familyOf } from "./variations.mjs";
import { variationItemsOf, variationsFor, visibleVariationsOf } from "../lib/variation-read.mjs";
import { costInputsFrom, worthSeenFrom } from "./item-sheet/price-ledger.mjs";

/** The flag holding the item's unmodified field values. */
export const PRISTINE = "pristine";

/** Split a damage string into its die text and trailing flat modifier. */
export function splitDamage(damage) {
  const s = String(damage ?? "").trim();
  const m = /^(.*?)\s*([+-])\s*(\d+)\s*$/.exec(s);
  if (!m || !m[1]) return { die: s, flat: 0 };
  return { die: m[1].trim(), flat: (m[2] === "-" ? -1 : 1) * parseInt(m[3], 10) };
}

/** Re-join a die and a flat modifier ("1d6", +1 → "1d6 + 1"; 0 → "1d6"). */
export function joinDamage(die, flat) {
  const base = String(die ?? "").trim();
  if (!flat) return base;
  if (!base) return `${flat > 0 ? "+" : "-"}${Math.abs(flat)}`;
  return `${base} ${flat > 0 ? "+" : "-"} ${Math.abs(flat)}`;
}

/** Apply a numeric delta to a damage string, combining with any existing one. */
export function withFlatDelta(damage, delta) {
  const { die, flat } = splitDamage(damage);
  return joinDamage(die, flat + (delta ?? 0));
}

/** A weapon's flat damage bonus: the system's `bonus.damage`, 0 where the item carries none. */
export function damageBonusOf(item) {
  const bonus = item?.system?.bonus;
  return Number((typeof bonus === "object" && bonus !== null ? bonus.damage : 0) ?? 0);
}

/**
 * The damage a weapon deals as text, as the throw rolls it: the formula with
 * the weapon's `bonus.damage` added. A blank formula stays blank, since no
 * figure stands in for a die. `formula` takes the die of a grip other than the
 * stored one.
 */
export function damageShownOf(item, formula = damageFormulaOf(item)) {
  return String(formula ?? "").trim() ? withFlatDelta(formula, damageBonusOf(item)) : "";
}

/**
 * The die a weapon item deals: the system's base damage formula, or a bare
 * `system.damage` string where the item carries one.
 */
export function damageFormulaOf(item) {
  const damage = item?.system?.damage;
  if (typeof damage === "string") return damage;
  return damage?.base?.formula ?? "";
}

/** A weapon's attack bonus: the system's field, or a bare `system.bonus` number where the item carries one. */
export function attackBonusOf(item) {
  const bonus = item?.system?.bonus;
  return Number((typeof bonus === "object" && bonus !== null ? bonus.attack : bonus) ?? 0);
}

/** The item's unmodified values — the stored snapshot, else the item as it is. */
export function pristineOf(item) {
  return (
    item?.getFlag?.(MODULE_ID, PRISTINE) ?? {
      bonus: attackBonusOf(item),
      damageBonus: damageBonusOf(item),
      ac: Number(item?.system?.ac?.value ?? 0),
      weight6: Number(item?.system?.weight6 ?? 0),
      cost: Number(item?.system?.cost ?? 0),
    }
  );
}

/**
 * The masterwork variation an item holds (a `masterwork.*` key), or null.
 * `seenOnly` leaves out one this seat may not see, for a display.
 */
export function heldMasterwork(item, opts) {
  return variationsFor(item, opts).find((v) => familyOf(v.system?.key) === "masterwork") ?? null;
}

/**
 * The masterwork tier an item is at: the `config.MASTERWORK` key of the
 * masterwork variation it holds, or null. A masterwork variation whose key no
 * tier names (one a Judge made by hand) is a tier of no name and answers null;
 * `heldMasterwork` finds it. Takes `heldMasterwork`'s options.
 */
export function masterworkTierOf(item, opts) {
  const key = heldMasterwork(item, opts)?.system?.key;
  return Object.keys(MASTERWORK).find((tier) => MASTERWORK[tier] === key) ?? null;
}
/** The accumulated scavenged condition on an item, or null. */
export const scavengedOf = (item) => item?.getFlag?.(MODULE_ID, "scavenged") ?? null;
/**
 * The armour class an item has lost to item loss, as a count above zero or 0.
 * It is a layer of its own, so rolling or clearing a scavenged condition never
 * touches it.
 */
export const itemLossAcOf = (item) => Math.max(0, Number(item?.getFlag?.(MODULE_ID, ITEM_FLAGS.ITEM_LOSS_AC)) || 0);

/**
 * What the rungs a named item has unlocked add to its fields (`unlockedBonuses`
 * counts them per category): a point of hit, damage or armour class each, and a
 * point of encumbrance off the weight.
 * @param {{hit:number, damage:number, ac:number, encumbrance:number}} rungs
 * @returns {{bonus:number, damage:number, ac:number, weight6:number}}
 */
export function namedDeltaOf(rungs) {
  return { bonus: rungs?.hit ?? 0, damage: rungs?.damage ?? 0, ac: rungs?.ac ?? 0, weight6: -(rungs?.encumbrance ?? 0) * 6 };
}

/**
 * The combined deltas of every active layer: the variations the item holds
 * (a masterwork tier and a silver plating among them), a scavenged condition,
 * the armour class item loss took and the rungs a named item has unlocked.
 * `named` takes another rung count in place of the item's own, and `null` none.
 * @returns {{bonus:number, damage:number, ac:number, weight6:number}}
 */
export function layerDeltas(item, { scavenged = scavengedOf(item), itemLossAc = itemLossAcOf(item), named = unlockedBonuses(item) } = {}) {
  // `costBaseMul` scales the weapon's OWN listed price, `costAdd` is then added,
  // and `costMul` scales the whole: silver (RR ch.4) cannot multiply a
  // masterwork surcharge (RR p. 159), and a scavenged item's fraction (RR
  // p. 160) applies last.
  const d = { bonus: 0, damage: 0, ac: 0, weight6: 0, costAdd: 0, costMul: 1, costBaseMul: 1 };
  if (scavenged) {
    d.bonus += scavenged.attack ?? 0;
    d.damage += scavenged.damage ?? 0;
    d.ac += scavenged.ac ?? 0;
    d.weight6 += (scavenged.encumbrance ?? 0) * 6;
    if (Number.isFinite(scavenged.valueMultiplier)) d.costMul *= scavenged.valueMultiplier;
  }
  d.ac -= itemLossAc;
  const rungs = namedDeltaOf(named);
  d.bonus += rungs.bonus;
  d.damage += rungs.damage;
  d.ac += rungs.ac;
  d.weight6 += rungs.weight6;

  // Variations: documents applied to this item that carry their own numbers.
  // Both halves share one delta set and one cost order.
  const applied = variationItemsOf(item);
  if (applied.length) {
    const byKey = new Map(applied.map((v) => [v.system?.key, definitionFrom(v)]));
    const v = sumDeltas(applied.map(entryOf), (key) => byKey.get(key) ?? null, { item });
    d.bonus += v.bonus;
    d.damage += v.damage;
    d.ac += v.ac;
    d.weight6 += v.weight6;
    d.costAdd += v.costAdd;
    d.costMul *= v.costMul;
    d.costBaseMul *= v.costBaseMul;
  }
  return d;
}

/**
 * Recompute an item's fields from its pristine baseline plus every active layer,
 * and write the result. Captures the baseline on the first layer; restores it
 * exactly and drops it when the last layer is cleared.
 *
 * `overrides` lets a caller recompute for a layer it is about to store (or
 * remove) without a second write — pass `{scavenged: null}` to drop the
 * scavenged condition, `{named: null}` to drop a named item's rungs.
 */
export async function recomputeItemFields(item, overrides = {}) {
  if (!item) return;
  const scavenged = "scavenged" in overrides ? overrides.scavenged : scavengedOf(item);
  const itemLossAc = "itemLossAc" in overrides ? overrides.itemLossAc : itemLossAcOf(item);
  const named = "named" in overrides ? overrides.named : unlockedBonuses(item);
  const anyNamed = Object.values(named ?? {}).some((n) => n > 0);
  const anyLayer = Boolean(scavenged) || itemLossAc > 0 || anyNamed || variationItemsOf(item).length > 0;

  const stored = item.getFlag?.(MODULE_ID, PRISTINE) ?? null;
  // With no snapshot yet, the item as it stands IS pristine.
  const base = stored ?? pristineOf(item);

  const update = {};
  if (!anyLayer) {
    // Nothing left: restore exactly, then forget the baseline.
    if (item.type === ITEM_TYPE.weapon) {
      update["system.bonus.attack"] = base.bonus;
      update["system.bonus.damage"] = base.damageBonus ?? 0;
    }
    if (item.type === ITEM_TYPE.armor) update["system.ac.value"] = base.ac;
    update["system.weight6"] = base.weight6;
    if (base.cost != null) update["system.cost"] = base.cost;
    await item.update?.(update);
    if (stored) await item.unsetFlag?.(MODULE_ID, PRISTINE);
    return;
  }

  const d = layerDeltas(item, { scavenged, itemLossAc, named });
  if (item.type === ITEM_TYPE.weapon) {
    update["system.bonus.attack"] = base.bonus + d.bonus;
    update["system.bonus.damage"] = (base.damageBonus ?? 0) + d.damage;
  }
  if (item.type === ITEM_TYPE.armor) update["system.ac.value"] = Math.max(0, base.ac + d.ac);
  update["system.weight6"] = Math.max(0, base.weight6 + d.weight6);
  // Price follows the layers: plating first, surcharge second, resale fraction
  // last. Rounded to a hundredth so a 67% of 3gp reads 2.01, not a float tail.
  const cost = (Number(base.cost ?? 0) * d.costBaseMul + d.costAdd) * d.costMul;
  update["system.cost"] = Math.round(cost * 100) / 100;
  if (!stored) update[`flags.${MODULE_ID}.${PRISTINE}`] = base;
  await item.update?.(update);
}

/**
 * The snapshot value that `recomputeItemFields` turns into `typed` under
 * `delta`, for one snapshot key (`bonus`, `damageBonus`, `ac`, `weight6`); a
 * number that is not one is null. The delta carries the damage under its own
 * name, `damage`.
 */
export function baseForTyped(key, typed, delta) {
  const base = Number(typed) - (delta?.[key === "damageBonus" ? "damage" : key] ?? 0);
  return Number.isFinite(base) ? base : null;
}

/**
 * Where the figures on an item came from, one clause per variation it holds
 * that this seat may see, joined as a tooltip: the document and page each was
 * read from. Empty when there is none.
 */
export function layerProvenance(item) {
  return visibleVariationsOf(item)
    .map((v) => `${v.name}: ${provenanceTip(sourceOf(v))}`)
    .join(" · ");
}

/**
 * The price ledger's inputs, read off an item's layers: the listed price, each
 * variation it holds (concealed ones flagged `hidden`, with where its figures
 * were read from) and the scavenged resale fraction as `condition`
 * (`labels` joined, empty when none was named).
 */
export function priceInputsOf(item) {
  const held = variationItemsOf(item);
  const inputs = costInputsFrom(item, held);
  return { ...inputs, variations: inputs.variations.map((terms, i) => ({ name: held[i].name, tip: provenanceTip(sourceOf(held[i])), ...terms })) };
}

/**
 * The unit price of an item as a seat reads it: the Judge's (`gm`) is the
 * document's own `system.cost`, which holds every variation; any other seat's
 * leaves out the concealed ones, the figure the item sheet shows it. The
 * reader decides by the seat it is told, never by the client it runs on, so a
 * request relayed to a Judge's client prices as the user who asked would see.
 * A magic item that seat has not fully identified reads its apparent figure,
 * or null where none is printed (`worthSeenFrom`), never the true worth its
 * `system.cost` holds.
 * @param {Item} item
 * @param {{gm: boolean}} seat
 * @returns {number|null}
 */
export function costSeenBy(item, { gm }) {
  return worthSeenFrom(item, variationItemsOf(item), { gm });
}

/**
 * Write an item's listed price, the figure its price ledger builds from. With
 * layers applied the listed price is the pristine cost and the document's cost
 * is recomputed from it; with none, the document's cost is the listed price.
 * The magic panel's Base cost control writes through here, to the same price
 * the item sheet's Listed price control edits, so a magic item's worth has one store.
 * @param {Item} item
 * @param {number} listed gp, clamped at zero
 */
export async function setListedPrice(item, listed) {
  const value = Math.max(0, Number(listed) || 0);
  if (item.getFlag?.(MODULE_ID, PRISTINE)) {
    await item.update({ [`flags.${MODULE_ID}.${PRISTINE}.cost`]: value });
    await recomputeItemFields(item);
  } else {
    await item.update({ "system.cost": value });
  }
}

/** Human summary of what the layers are doing, for the sheet. */
export function layerSummary(item) {
  const d = layerDeltas(item);
  const bits = [];
  if (d.bonus) bits.push(`${d.bonus > 0 ? "+" : ""}${d.bonus} hit`);
  if (d.damage) bits.push(`${d.damage > 0 ? "+" : ""}${d.damage} dmg`);
  if (d.ac) bits.push(`${d.ac > 0 ? "+" : ""}${d.ac} AC`);
  if (d.weight6) bits.push(`${d.weight6 > 0 ? "+" : ""}${(d.weight6 / 6).toFixed(2).replace(/\.?0+$/, "")} st`);
  const sc = scavengedOf(item);
  if (sc?.breaks) bits.push(game.i18n.localize("ACKS-EQUIPMENT.itemSheet.condition.breakable"));
  if (sc?.cannotSneak) bits.push("cannot sneak");
  if (sc?.initiative) bits.push(`${sc.initiative} init`);
  for (const n of sc?.notes ?? []) bits.push(n);
  // The price effect, so the sheet's figure is explained.
  const base = pristineOf(item);
  if (d.costAdd || d.costMul !== 1 || d.costBaseMul !== 1) {
    const priced = Math.round((Number(base.cost ?? 0) * d.costBaseMul + d.costAdd) * d.costMul * 100) / 100;
    bits.push(`${priced}gp (was ${base.cost ?? 0}gp)`);
  }
  return bits.join(", ");
}

void globalThis.game;
