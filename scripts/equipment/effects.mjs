/* global game, foundry */
/**
 * Data-driven modifier discovery + the module-managed "Equipment Loadout"
 * Active Effect.
 *
 * Mechanics live as Active Effect changes keyed `flags.acks-extras.<domain>`
 * on `ability`/`weapon`/`armor` items. The collector
 * below reads them. The loadout AE translates the abilities' typed modifiers
 * and the style and helmet figures the import holds into changes on the real
 * core fields (`system.ac.mod`, `system.attack.mod.*`) so core's own AC
 * computation and attack throw consume them. A bonus to one of those fields
 * that an effect states itself is keyed to the field, and Foundry applies it.
 * The effect is written by a sync after the item write resolves;
 * in between, `enforce.mjs` `holdLoadout` presents the same changes to the
 * actor's preparation through `lib/patches/prepared-changes.mjs`, so a read
 * right after the write sees the figures the sync is about to store.
 */
import { EFFECT_PREFIX, MODULE_ID, EFFECT_DOMAINS, LOADOUT_EFFECT_NAME, LOADOUT_EFFECT_FLAG, LOADOUT_EFFECT_ID, LOADOUT_PARTS_FLAG } from "./constants.mjs";
import { STYLE } from "./config.mjs";
import { shieldACCorrection, shieldEncumbranceDelta6, specApplies, VARIANTS_TABLE } from "./overlays/shield-variants.mjs";
import { HELM_TABLE, enclosingHelmActive, helmFigures } from "./overlays/enclosing-helm.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { isOverridden } from "../lib/tables.mjs";
import { GEAR_TABLES, gearCite, gearRule } from "./gear-rules-figure.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { bridgeContributions } from "./abilities-bridge.mjs";
import { appliedEffects, makeEffectMeta, activeNumericChanges, csvFlagSet, csvFlagValue, csvTokens, orderedChanges, changeType, CHANGE, sumModifiers } from "../lib/effect-scan.mjs";
import { creatureKinds } from "../lib/actor-read.mjs";
import { standingModifiers, registerGate } from "../lib/typed-modifiers.mjs";
import { lightlyEquipped, armourCeiling } from "./proficiency.mjs";
import { resolveArmourGate } from "./armour-limits.mjs";
import { managedDelete } from "../lib/managed-effects.mjs";
import { acWaiverSources } from "../lib/conditions.mjs";
import { CONDITION_STEP_KEYS, conditionSteps } from "../lib/roll-mods.mjs";
import { LOAD6_KEY } from "../lib/constants.mjs";

const effectMeta = makeEffectMeta(MODULE_ID);

/**
 * Collect every modifier an actor's effects contribute to one numeric domain.
 * @returns {{id,label,value,situational,condition,effectId,itemId,source}[]} `itemId` is the item that holds the effect
 */
export function collectEffectModifiers(actor, domain) {
  const found = [];
  for (const { effect, value } of activeNumericChanges(actor, `${EFFECT_PREFIX}${domain}`)) {
    const meta = effectMeta(effect);
    found.push({
      id: `fx-${effect.id ?? foundry.utils.randomID()}-${domain}`,
      label: meta.target ? `${meta.label} (${meta.target})` : meta.label,
      value,
      situational: Boolean(meta.condition),
      condition: meta.condition,
      effectId: effect.id ?? null,
      itemId: String(effect.parent?.id ?? ""),
      source: "effect",
    });
  }
  // Abilities-modelled items contribute through the bridge (never both ways —
  // the bridge stands aside for items carrying native effect changes).
  for (const c of bridgeContributions(actor).numeric.get(domain) ?? []) {
    found.push({
      id: `bridge-${domain}-${found.length}`,
      label: c.label,
      value: c.value,
      situational: false,
      condition: null,
      source: "abilities",
    });
  }
  return found;
}

/** Sum the always-on (non-situational) modifiers of a numeric domain. */
export function sumEffectModifiers(actor, domain) {
  return sumModifiers(collectEffectModifiers(actor, domain));
}

/**
 * True when any active effect — or a bridged ability — contributes to the domain.
 * A raw key scan by design (any change, even zero-valued, counts) — unlike
 * henchmen's collector-backed variant. With `elected` (a Set of effect ids), an
 * effect that carries a condition counts only when it is in the set: a mark
 * that is an election no automation makes (`conditionalEffects`).
 */
export function hasEffectFlag(actor, domain, { elected = null } = {}) {
  const key = `${EFFECT_PREFIX}${domain}`;
  for (const effect of appliedEffects(actor)) {
    if (effect.disabled) continue;
    if ((effect.changes ?? []).every((c) => !(c.key === key))) continue;
    if (elected && effectMeta(effect).condition && !elected.has(effect.id)) continue;
    return true;
  }
  const bridged = bridgeContributions(actor);
  return bridged.booleans.has(domain) || bridged.numeric.has(domain) || bridged.strings.has(domain);
}

/**
 * The active effects that carry a condition and write one of the domains: what
 * a player elects for one attack. An effect with no condition is always on and
 * is never offered.
 * @param {Actor} actor
 * @param {string[]} domains
 * @param {Item|null} [holder]  the one item whose effects are asked, any holder where absent
 * @returns {{id: string, label: string, condition: string}[]}
 */
export function conditionalEffects(actor, domains, holder = null) {
  const keys = new Set(domains.map((d) => `${EFFECT_PREFIX}${d}`));
  const out = [];
  for (const effect of appliedEffects(actor)) {
    if (effect.disabled || !effect.id || (holder && effect.parent?.id !== holder.id) || (effect.changes ?? []).every((c) => !keys.has(c.key))) continue;
    const meta = effectMeta(effect);
    if (meta.condition) out.push({ id: effect.id, label: meta.label, condition: meta.condition });
  }
  return out;
}

/** Collect CSV string flags of a domain into a lowercased Set. */
export function collectStringFlags(actor, domain) {
  const out = csvFlagSet(actor, `${EFFECT_PREFIX}${domain}`);
  for (const token of bridgeContributions(actor).strings.get(domain) ?? []) out.add(token);
  return out;
}

/**
 * The one value a single-valued string domain holds (`damageAttribute`),
 * lowercased, or null: the Active Effects' (`csvFlagValue`), else the first
 * token the abilities bridge contributes.
 */
export function stringFlagValue(actor, domain) {
  const own = csvFlagValue(actor, `${EFFECT_PREFIX}${domain}`);
  if (own) return own;
  const [bridged] = bridgeContributions(actor).strings.get(domain) ?? [];
  return bridged ? String(bridged).toLowerCase() : null;
}

/**
 * What marks the actor as a non-proficient wearer: one entry for each source
 * whose `nonProficientWearers` effect grants a kind the actor answers to
 * (`creatureKinds`), the item carrying the effect, or null for an effect on
 * the actor itself. An unworn piece's effect is suppressed by the wear patch
 * and never reaches `orderedChanges`, so it, a disabled effect and a wearer of
 * no listed kind give an empty list.
 * @returns {(Item|null)[]}
 */
export function wearerMarkedPieces(actor) {
  const kinds = creatureKinds(actor);
  const out = [];
  for (const { effect, change } of orderedChanges(actor, `${EFFECT_PREFIX}${EFFECT_DOMAINS.NON_PROFICIENT_WEARERS}`)) {
    if (changeType(change) === CHANGE.SUBTRACT || csvTokens(change.value).every((t) => !kinds.has(t))) continue;
    const piece = effect.parent && effect.parent !== actor ? effect.parent : null;
    if (!out.includes(piece)) out.push(piece);
  }
  return out;
}

// The gates the loadout can decide: how heavily the character is dressed and
// which fighting style it fights in. Lazy reads, so the cycle with
// proficiency.mjs (which reads this file's collectors) resolves at call time.
registerGate("lightlyEquipped", (actor, gate, ctx) => (ctx.loadout ? lightlyEquipped(actor, ctx.loadout, gate) : null));
// An armour limit's verdict is "the limit stands now": true is a loadout over
// the ceiling, the answer `armourLimitedAbilities` collects per ability.
registerGate("armourCeiling", (actor, gate, ctx) => (ctx.loadout ? armourCeiling(ctx.loadout, resolveArmourGate(gate, actor)) : null));
/**
 * The AC of the body armour core counts: the last equipped suit or helmet in item order, as core's `computeAC` assigns it. A shield is not body armour.
 * @param {{items: Iterable<{id?: string, system?: {ac?: {value?: unknown}}}>}} actor
 * @param {import("./loadout.mjs").Loadout} loadout
 * @returns {number} 0 where none is worn
 */
function bodyArmourAC(actor, loadout) {
  /** @type {Set<unknown>} */
  const worn = new Set([...loadout.extraArmor, ...(loadout.armor ? [loadout.armor] : []), ...loadout.helmets].map((p) => /** @type {{id?: string}} */ (p).id));
  let figure = 0;
  for (const item of actor.items) if (worn.has(item.id)) figure = Number(item.system?.ac?.value) || 0;
  return figure;
}
// The `exceedsArmour` gate: a bonus that does not stack with armour counts only by how far it exceeds the body armour's own AC, so the larger of the two applies and never the sum.
/** @type {(actor: {items: Iterable<{id?: string, system?: {ac?: {value?: unknown}}}>}, gate: object, ctx: {loadout?: import("./loadout.mjs").Loadout | null, value?: number}) => number | true | null} */
const exceedsArmourWorth = (actor, _gate, ctx) => {
  if (!ctx.loadout) return null;
  return typeof ctx.value === "number" ? Math.max(0, ctx.value - bodyArmourAC(actor, ctx.loadout)) : true;
};
registerGate("exceedsArmour", exceedsArmourWorth);
registerGate("activeStyle", (actor, gate, ctx) => {
  if (!gate.style || !ctx.loadout) return null;
  return String(ctx.loadout.activeStyle ?? "").toLowerCase() === String(gate.style).toLowerCase();
});
// The active style, and the character specialized in it: Fighting Style
// Specialization's bonuses (RR ch. 3) stand on the one style a pick names,
// read from the trained styles every copy contributes. The Weapon and Shield
// bonus is withheld where the shield variant says the shield cannot take it.
registerGate("specializedStyle", (actor, gate, ctx) => {
  if (!gate.style || !ctx.loadout) return null;
  const style = String(gate.style).toLowerCase();
  if (String(ctx.loadout.activeStyle ?? "").toLowerCase() !== style) return false;
  if (!specializedIn(actor).has(style)) return false;
  return style === STYLE.WEAPON_SHIELD.toLowerCase() ? specApplies(ctx.loadout) : true;
});

/** The styles a character is specialized in, lowercased: the `<style>:spec` tokens of its trained styles. */
function specializedIn(actor) {
  const out = new Set();
  for (const s of collectStringFlags(actor, EFFECT_DOMAINS.STYLE_PROFICIENT)) {
    const [style, kind] = s.split(":", 2);
    if (kind === "spec") out.add(style);
  }
  return out;
}

/** The equipment table the dual weapon style's attack modifier is imported into (RR ch. 10, "Fighting Style"). */
export const DUAL_STYLE_TABLE = GEAR_TABLES.dualStyle;

/**
 * The dual weapon style's attack modifier as the actor stores it, or null until imported; nothing applies in its place.
 * @param {unknown} holder the actor whose stamp it reads
 */
export function dualStyleFigure(holder) {
  return gearRule("dualStyle", holder);
}

/**
 * Where a ledger part's figure was read, at render: `{judge: true}` where the
 * Judge's own edit holds the table the part names, `{cite}` where the import
 * recorded the page it read, or null for a part that names no table or a
 * table with no page recorded.
 * @param {unknown} part a ledger part
 * @param {unknown} holder the actor whose stamp names the page
 */
export function partSource(part, holder) {
  const table = isRecord(part) ? part["table"] : null;
  if (typeof table !== "string" || !table) return null;
  if (isOverridden(RULEDATA_DOC, table)) return { judge: true };
  const cite = gearCite(table, holder);
  return cite ? { cite } : null;
}

/**
 * The correction the loadout effect writes to `system.ac.mod`, a negative
 * figure or 0. Core's AC computation adds every equipped shield's AC
 * unconditionally; two rules can say a shield grants nothing (its variant and
 * strap, the fighting style), and each cancels the AC of the shields it
 * covers. The more cancelling of the two stands.
 * @param {Actor} actor
 * @param {import("./loadout.mjs").Loadout} loadout
 * @returns {number}
 */
export function shieldACCut(actor, loadout) {
  const hasShieldSpec = specializedIn(actor).has(STYLE.WEAPON_SHIELD.toLowerCase());
  const variantCut = shieldACCorrection(loadout, hasShieldSpec, actor);
  const styleCut = loadout.shieldStyled === false ? -(loadout.shields ?? []).reduce((n, s) => n + Number(s.system?.ac?.value ?? 0), 0) : 0;
  return Math.min(variantCut, styleCut);
}

/**
 * Compute the loadout Active Effect changes for the current loadout.
 * Returns AE `changes` entries; `buildLoadoutParts` adds the ledger naming
 * each one.
 * @param {Actor} actor
 * @param {import("./loadout.mjs").Loadout} loadout
 */
export function buildLoadoutChanges(actor, loadout) {
  return buildLoadoutParts(actor, loadout).changes;
}

/**
 * The loadout effect's changes with the ledger that names them: `parts[i]`
 * says what wrote `changes[i]` (`{label}` for a named source, `{labelKey}`
 * for one of this feature's own rules, plus `itemId`, `unverified` and
 * `gated` for an ability's typed modifier). Every change is its own
 * contribution, so a tooltip can name each ability with its figure.
 * @param {Actor} actor
 * @param {import("./loadout.mjs").Loadout} loadout
 * @returns {{changes: object[], parts: object[]}}
 */
export function buildLoadoutParts(actor, loadout) {
  // v14: an AE change carries a string `type` (a key of
  // CONST.ACTIVE_EFFECT_CHANGE_TYPES; the enum's numbers are default
  // priorities). The old numeric `mode` survives only as a compatibility shim
  // whose SETTER does Number(mode) — so writing mode:"add" yields NaN and never
  // sets type at all. Write `type` directly.
  const ADD = "add";
  const changes = [];
  const parts = [];
  // Every change is priority 20, so the order Foundry applies them is document
  // order and `parts[i]` stays beside `changes[i]`.
  const write = (key, type, value, part) => {
    if (!value) return;
    changes.push({ key, type, value: String(value), priority: 20 });
    parts.push(part);
  };
  // A rule whose figure is an imported table names it, so a tooltip can cite the page at render.
  const rule = (labelKey, table) => (table ? { labelKey, table } : { labelKey });
  const add = (key, value, part = rule("ACKS-EQUIPMENT.part.rule")) => write(key, ADD, value, part);

  // Fighting Style Specialization's bonuses are the proficiency's own typed
  // modifiers, gated `specializedStyle`, and arrive with the abilities' parts
  // below. The specialized styles still decide the shield correction.
  // The dual weapon style's own modifier (RR ch. 10, "Fighting Style"):
  // independent of Specialization, whose bonus adds to it. Untrained use still
  // takes the non-proficiency penalty, applied per-weapon in attack-mods.mjs.
  if (loadout.activeStyle === STYLE.DUAL) add("system.attack.mod.melee", dualStyleFigure(actor), rule("ACKS-EQUIPMENT.part.dualWield", DUAL_STYLE_TABLE));

  // The abilities' typed modifiers: every standing or gated spec, after
  // stacking and stand-aside (lib/typed-modifiers.mjs), one change each. The
  // gates read this loadout, so armour put on drops a gated part here.
  for (const p of standingModifiers(actor, { ctx: { loadout } }).parts) {
    write(p.path, p.type, p.value, { label: p.label, itemId: p.itemId, target: p.target, unverified: p.unverified, gated: p.gated });
  }

  // Non-proficient use (RR p. 15): bonuses only — an attribute PENALTY
  // still applies, so cancel max(0, dex.mod).
  if (loadout.nonProficientUse) {
    add("system.ac.mod", -Math.max(0, Number(actor.system?.scores?.dex?.mod ?? 0)), rule("ACKS-EQUIPMENT.part.nonProficient"));
  }

  // The armour part of AC is core's alone: it sums every equipped armour that is
  // not a shield, a helmet included, and this effect writes nothing for it.
  add("system.ac.mod", shieldACCut(actor, loadout), rule("ACKS-EQUIPMENT.part.shield"));

  // The system folds a condition's step into Armor Class, so a step an ability
  // waives (Skirmishing, RR p. 121) is given back here.
  const waivers = acWaiverSources(actor);
  for (const { condition, value } of conditionSteps(actor, CONDITION_STEP_KEYS.ac).waived) {
    add(CONDITION_STEP_KEYS.ac, -value, { label: (waivers.get(condition) ?? []).map(({ name }) => name).join(", "), gated: true });
  }

  // JJ shield variants rate an equipped shield by its form and carry state rather than by the
  // item's own weight (a kite shield rides lighter mounted, a buckler counts as one item), so
  // the difference is stored here and the encumbrance wrap reads it back (`effectLoad6`)
  // without reading the forms. No profile, no add: the item's own weight stands.
  add(LOAD6_KEY, shieldEncumbranceDelta6(actor), rule("ACKS-EQUIPMENT.part.shieldWeight", VARIANTS_TABLE));

  // Enclosing (heavy) helmet (RR ch. 4, "Helmet, Heavy"): affects the field
  // the surprise matrix reads (system.surprise.avoidsurprise), by the figure
  // the import holds and not before. Listening is a proficiency throw with no
  // field; Mortal Wounds is core's, via hasHeavyHelm.
  if (enclosingHelmActive(actor)) add("system.surprise.avoidsurprise", helmFigures(actor).surprise, rule("ACKS-EQUIPMENT.part.helm", HELM_TABLE));

  return { changes, parts };
}

/** The update of the loadout effect that stores `changes` with their ledger `parts`: the one shape `syncLoadoutEffect` and the loadout figure write. */
export const loadoutUpdate = ({ changes, parts }) => ({ changes, disabled: false, [`flags.${MODULE_ID}.${LOADOUT_PARTS_FLAG}`]: parts });

/**
 * Stable hash of an AE changes array and its ledger, for dedupe. The ledger
 * is hashed with the changes in document order, so a renamed ability or a
 * part that moved rewrites the effect even where the sums are unchanged.
 */
export function changesHash(changes, parts = []) {
  // Read `type`, never `mode`: touching the shimmed `mode` getter logs a v14
  // deprecation warning on every rebuild.
  return JSON.stringify([changes.map((c) => [c.key, c.type, String(c.value)]), parts]);
}

/**
 * What wrote one change of the loadout effect: the ledger entry beside it,
 * or null for an effect that is not the loadout or a change it does not
 * name. Readers name a part by `label`, else by localizing `labelKey`.
 */
export function loadoutPart(effect, change) {
  if (!effect?.getFlag?.(MODULE_ID, LOADOUT_EFFECT_FLAG) && effect?.flags?.[MODULE_ID]?.[LOADOUT_EFFECT_FLAG] !== true) return null;
  const index = (effect.changes ?? []).indexOf(change);
  const parts = effect.flags?.[MODULE_ID]?.[LOADOUT_PARTS_FLAG];
  return index !== -1 && Array.isArray(parts) ? (parts[index] ?? null) : null;
}

/** Every module-managed loadout effect on an actor. There should be exactly one. */
function loadoutEffects(actor) {
  return (actor.effects ?? []).filter((e) => e.getFlag?.(MODULE_ID, LOADOUT_EFFECT_FLAG) === true);
}

/** Find the module-managed loadout effect on an actor, if any — the one under `LOADOUT_EFFECT_ID` first. */
export function findLoadoutEffect(actor) {
  const all = loadoutEffects(actor);
  return all.find((e) => e.id === LOADOUT_EFFECT_ID) ?? all[0] ?? null;
}

/**
 * Whether an actor was deleted while a write to it was under way.
 * @param {unknown} actor
 * @returns {boolean}
 */
const isDeleted = (actor) => {
  const { id, collection } = /** @type {{id: string, collection?: Map<string, unknown>}} */ (actor);
  return collection?.has(id) === false;
};

/**
 * Run a loadout write that a second writer may have overtaken: a refusal is
 * swallowed when `overtaken()` finds the document already created, or already
 * gone, under it, and rethrown otherwise. The refusal reaches this client
 * after the other writer's change does, so the read after it is current.
 * Swallowing is safe because each writer's last sync reads the settled actor,
 * and two syncs reading one state write one answer.
 */
async function writeUnlessRaced(write, overtaken) {
  try {
    return await write();
  } catch (error) {
    if (overtaken()) return null;
    throw error;
  }
}

/**
 * Create/update/delete the managed loadout Active Effect to match the computed
 * changes. No-ops when unchanged. Only runs where the user may modify the actor;
 * otherwise a GM client handles it (see module.mjs primary-GM routing).
 * With `last`, an effect standing ahead of another is made again, so it ends behind them all.
 * @returns {Promise<void>}
 */
export async function syncLoadoutEffect(actor, loadout, { last = false } = {}) {
  if (!actor?.isOwner) return;
  const { changes, parts } = buildLoadoutParts(actor, loadout);
  const standing = findLoadoutEffect(actor);
  const removed = Boolean(standing) && (!changes.length || (last && actor.effects.contents[actor.effects.size - 1] !== standing));
  if (removed) await writeUnlessRaced(() => standing.delete(managedDelete()), () => isDeleted(actor) || !actor.effects.has(standing.id));
  if (!changes.length || isDeleted(actor)) return;
  let existing = removed ? null : standing;

  const desired = {
    name: LOADOUT_EFFECT_NAME,
    icon: "icons/svg/upgrade.svg",
    img: "icons/svg/upgrade.svg",
    changes,
    transfer: false,
    disabled: false,
    flags: { [MODULE_ID]: { [LOADOUT_EFFECT_FLAG]: true, [LOADOUT_PARTS_FLAG]: parts } },
  };

  if (!existing) {
    // Refused when another writer created it first; this one then reconciles
    // the effect that writer made, as if it had been here all along.
    const made = await writeUnlessRaced(
      () => actor.createEmbeddedDocuments("ActiveEffect", [{ ...desired, _id: LOADOUT_EFFECT_ID }], { keepId: true }),
      () => isDeleted(actor) || actor.effects.has(LOADOUT_EFFECT_ID),
    );
    if (made || isDeleted(actor)) return;

    existing = findLoadoutEffect(actor);
  }
  const stored = existing.flags?.[MODULE_ID]?.[LOADOUT_PARTS_FLAG] ?? [];
  if (changesHash(existing.changes ?? [], stored) !== changesHash(changes, parts)) {
    const id = existing.id;
    // The ledger is an array: an update replaces it whole, so a shorter one
    // leaves no stale tail.
    await writeUnlessRaced(
      () => existing.update(loadoutUpdate({ changes, parts })),
      () => isDeleted(actor) || !actor.effects.has(id),
    );
  }
}
