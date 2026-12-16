/* global game */
/**
 * Overlay: JJ shield variants (Judges Journal pp. 407–408; equipment RULES.md §4).
 * Gated by the `overlayShieldVariants` world setting; off, every shield is the
 * plain shield core already models.
 *
 * Two facts drive the automation, and core models neither:
 *
 *  1. A **strapped** shield (back/front) is not in a hand. It costs no hand,
 *     cannot form the Weapon & Shield fighting style or take its
 *     Specialization, and its AC applies only situationally, so it does not
 *     raise ordinary AC.
 *  2. A form whose carried cell prints no AC of its own (`specOnly`) grants its
 *     AC only to a character with Fighting Style Specialization (Weapon &
 *     Shield).
 *
 * Core adds any equipped shield's `ac.value` unconditionally, so where the
 * shield gives nothing the overlay contributes a negative correction to
 * `system.ac.mod`. See docs/equipment/DECISIONS.md, "Shields cancel rather than fight core (JJ variants)".
 *
 * Mounted, a form whose profile is `noMount` grants no ordinary AC (the lib
 * records who is riding what), and `mountEnc` is read by `shieldEnc6`.
 *
 * The profiles are the imported `shieldVariants` table (`shieldVariants`),
 * one per form key, and the overlay holds no form or figure of its own. A
 * profile holds what the code reads: `handAC`, `frontAC`, `specOnly`, `spec`,
 * `noBack`, `noMount`, the encumbrance figures `enc`, `encItem`, `frontEnc`,
 * `mountEnc`, and, where a profile states it, the Defend column `defend` (read
 * by `shieldDefends`). A shield with no profile (nothing imported, no form set,
 * a form the table lacks) is the plain shield: it grants its AC in hand, is
 * never cut, and weighs what the item says.
 *
 * The loss of a shield's benefit while vulnerable and the mounted
 * self-or-mount protection choice are not automated; the item descriptions
 * surface them for the Judge.
 */
import { overlayGate } from "../settings.mjs";
import { MODULE_ID, SETTINGS, ITEM_FLAGS, LANG } from "../constants.mjs";
import { STYLE } from "../config.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { coreWeight6Of, stackCountOf } from "../../lib/item-model.mjs";
import { citeOf, isOverridden, optTable } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { RULEDATA_DOC } from "./scavenged.mjs";

const loc = makeLoc(LANG);

/** Whether the `overlayShieldVariants` world setting is on. */
export const overlayEnabled = overlayGate(SETTINGS.OVERLAY_SHIELD_VARIANTS);

/** The ruledata table the variant profiles are read from. Written as a literal in `module.mjs` `expectTables`. */
export const VARIANTS_TABLE = "shieldVariants";

/**
 * The imported variant profiles, `{formKey: profile}`, or null with nothing
 * imported or the table not loaded yet (a read of a cold table starts its
 * load). A key a row of the table holds is a form a shield can be set to; a
 * row that did not read (`__missing`) is no form. Preparation never calls this:
 * the shield's weight is stored on the loadout effect (`shieldEncumbranceDelta6`
 * is read where that effect is built), and a writer or a veto awaits the table
 * first (`tables.mjs`).
 */
export function shieldVariants() {
  const table = optTable(RULEDATA_DOC, VARIANTS_TABLE);
  if (!table || typeof table !== "object") return null;
  const forms = Object.entries(table).filter(([, profile]) => profile && typeof profile === "object" && !profile.__missing);
  return forms.length ? Object.fromEntries(forms) : null;
}

/** The form keys the table holds, in its order; empty with nothing imported. */
export const shieldVariantKeys = () => Object.keys(shieldVariants() ?? {});

/**
 * Where the profiles came from, for a tooltip: `{judge: true}` where the
 * Judge's own edit holds the table, otherwise `{cite}`, the page the import
 * recorded or, with nothing imported, the page reference this feature ships.
 * @returns {{judge: true}|{cite: string}}
 */
export function shieldVariantsSource() {
  if (isOverridden(RULEDATA_DOC, VARIANTS_TABLE)) return { judge: true };
  return { cite: citeOf(RULEDATA_DOC, VARIANTS_TABLE) ?? loc("variant.cite") };
}

/**
 * The variant profile for a shield item, or null: the overlay is off, the item
 * carries no form, the form is not in the table, or nothing is imported. A
 * shield with no profile is the plain shield core already models, and every
 * reader below treats null so.
 */
export function variantOf(item) {
  if (!overlayEnabled()) return null;
  const key = item?.getFlag?.(MODULE_ID, ITEM_FLAGS.SHIELD_VARIANT);
  const forms = key ? shieldVariants() : null;
  return forms && Object.hasOwn(forms, key) ? forms[key] : null;
}

/**
 * Where the shield is carried: "hand" (default), "back", or "front".
 *
 * A shield that cannot be slung on the back (`noBack`) reads "hand" whatever
 * its flag says; every other function asks here, so a bad flag reaches none of
 * the hand budget, the AC correction or the encumbrance sum.
 */
export function strapOf(item) {
  if (!overlayEnabled()) return "hand";
  const strap = item?.getFlag?.(MODULE_ID, ITEM_FLAGS.STRAP) ?? "hand";
  if (strap === "back" && variantOf(item)?.noBack) return "hand";
  return strap;
}

/** May this shield be carried this way? Used by the UI to offer valid options. */
export function canStrap(item, strap) {
  if (strap !== "back") return true;
  return !variantOf(item)?.noBack;
}

/**
 * Cycle a shield's carry position: hand → back → front → hand, skipping any
 * position this shield cannot take (a profile that is `noBack` has no back). A
 * strapped shield costs no hand (RR/JJ p407). Inert with the overlay off, when
 * `strapOf` always reports "hand".
 * @returns {Promise<string>} the new strap position.
 */
export async function cycleStrap(item) {
  const order = ["hand", "back", "front"];
  let i = (order.indexOf(strapOf(item)) + 1) % order.length;
  for (let guard = 0; guard < order.length && !canStrap(item, order[i]); guard++) {
    i = (i + 1) % order.length;
  }
  const next = order[i];
  if (next === "hand") await item.unsetFlag?.(MODULE_ID, ITEM_FLAGS.STRAP);
  else await item.setFlag?.(MODULE_ID, ITEM_FLAGS.STRAP, next);
  return next;
}

/**
 * Does the Defend action read this shield as it is carried now?
 *
 * A variant's data may state it per carry position, `defend: { hand, front,
 * back }`, each a boolean (the variants table's Defend column). A position the
 * data does not state reads as it does for any shield: held in a hand or on the
 * front counts, slung on the back does not. A shield with no variant data, and
 * every shield with the overlay off, reads that way throughout.
 */
export function shieldDefends(item) {
  const strap = strapOf(item);
  const stated = variantOf(item)?.defend?.[strap];
  return typeof stated === "boolean" ? stated : strap !== "back";
}

/** True when the shield occupies a hand (and so can form Weapon & Shield). */
export function occupiesHand(item) {
  return strapOf(item) === "hand";
}

/**
 * Is this actor on a mount? Answered by the lib, which owns the binding; with
 * no mount binding, "no".
 */
export function mounted(actor) {
  return Boolean(globalThis.acksExtras?.lib?.mount?.isMounted?.(actor));
}

/**
 * Does this shield raise ORDINARY armour class right now?
 * @param {Item} item
 * @param {boolean} hasShieldSpec Fighting Style Specialization (Weapon & Shield)
 * @param {Actor} [actor] the wielder, for the mounted rules
 */
export function grantsOrdinaryAC(item, hasShieldSpec, actor = null) {
  const v = variantOf(item);
  // A `noMount` shield grants nothing while mounted.
  if (v?.noMount && mounted(actor)) return false;
  if (strapOf(item) !== "hand") {
    // A front-strapped shield with `frontAC` still covers the front; a
    // back-strapped one protects only the rear, which is situational.
    return strapOf(item) === "front" && Boolean(v?.frontAC);
  }
  // No profile is the plain shield, which grants its AC in hand.
  if (!v) return true;
  if (v.specOnly) return Boolean(hasShieldSpec);
  return Boolean(v.handAC);
}

/**
 * Correction for `system.ac.mod` that cancels core's unconditional shield
 * bonus where a shield grants no ordinary AC. Core adds the ac.value of every
 * equipped shield, so the correction is the sum of those of them that grant
 * none.
 * @returns {number} 0 or a negative correction
 */
export function shieldACCorrection(loadout, hasShieldSpec, actor = null) {
  if (!overlayEnabled()) return 0;
  const cut = (loadout?.shields ?? [])
    .filter((shield) => !grantsOrdinaryAC(shield, hasShieldSpec, actor))
    .reduce((n, shield) => n + Number(shield.system?.ac?.value ?? 0), 0);
  return cut ? -cut : 0;
}

/**
 * A shield's encumbrance in `weight6`, given how it is being carried.
 *
 * The variant table's `enc`, `encItem`, `frontEnc` and `mountEnc` give the
 * rating. Its values are in STONE; an `encItem` shield is rated as a single
 * item, 1/6 stone. A `frontEnc` larger than `enc` is intended: a front strap
 * makes the shield heavier.
 *
 * @returns {number|null} weight6, or null when the overlay is off, the shield
 *                        has no profile or the profile states no figure, and
 *                        core's own item weight should stand
 */
export function shieldEnc6(item, actor = null) {
  if (!overlayEnabled()) return null;
  const v = variantOf(item);
  if (!v) return null;
  if (v.encItem) return 1; // one item = 1/6 stone

  // A figure the profile does not state leaves the item's own weight standing.
  let stone = v.enc;
  // A strap has no mounted or dismounted column: a front-strapped shield
  // weighs its front figure, and `mountEnc` is the one for a shield in hand.
  if (strapOf(item) === "front" && v.frontEnc != null) stone = v.frontEnc;
  else if (v.mountEnc != null && mounted(actor)) stone = v.mountEnc;
  return stone == null ? null : stone * 6;
}

/**
 * Correction to core's flat encumbrance sum for the shields an actor is
 * carrying, in `weight6`. Core adds each item's own `weight6` times its quantity
 * (`coreWeight6Of`); a shield is rated by variant and carry state instead, each
 * of a stack alike, so the difference is contributed. Only EQUIPPED shields are
 * re-rated; one in a pack weighs what the item says. The loadout effect stores
 * the result as a load add (`effects.mjs` `buildLoadoutParts`), so a reader of
 * the encumbrance sees it through `effectLoad6` and reads no table.
 */
export function shieldEncumbranceDelta6(actor) {
  if (!overlayEnabled()) return 0;
  let delta = 0;
  for (const item of actor?.items ?? []) {
    if (item.type !== ITEM_TYPE.armor || item.system?.type !== "shield" || !item.system?.equipped) continue;
    const want = shieldEnc6(item, actor);
    if (want == null) continue;
    delta += want * (stackCountOf(item) ?? 1) - coreWeight6Of(item);
  }
  return delta;
}

/** Is Weapon & Shield Specialization applicable to this loadout's shield? */
export function specApplies(loadout) {
  if (!overlayEnabled()) return true;
  const shield = loadout?.shield;
  if (!shield) return true;
  return strapOf(shield) === "hand" && variantOf(shield)?.spec !== false;
}

void STYLE;
