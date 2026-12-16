// @ts-check
/**
 * Shared Active-Effect scanning core for the data-driven modifier features
 * (equipment, henchmen and the character sheet read their modifiers through
 * it; the identical parts live here, the divergent tails stay in the
 * features).
 *
 * A change is read the way Foundry 14 applies it. Each carries a string
 * `type` — a key of `CONST.ACTIVE_EFFECT_CHANGE_TYPES`, whose value is that
 * type's default priority — and an optional `priority`. Every enabled change
 * on a key applies in priority order, ties in document order, onto the
 * field's base (an earlier phase's changes first): `add` and `subtract` shift it, `multiply` scales it,
 * `override` sets it, `upgrade` and `downgrade` bound it, and any other type
 * (`custom`, or one a package registered) is that package's to apply and
 * contributes nothing to a number. A CSV flag of this module's is a set of
 * grants, which Foundry has no arithmetic for: `add`, `override` and `custom`
 * each put their tokens in and `subtract` takes them out (`csvFlagSet`), and
 * a flag holding one value takes the last token put in (`csvFlagValue`).
 * The numeric `mode` the retired enum named
 * survives on a change only as a shim that logs a deprecation on every read,
 * so nothing here touches it.
 *
 * DELIBERATELY NOT SHARED — the divergences are semantic, not accidental:
 *  - `hasEffectFlag`: equipment = raw key scan + bridge domains; henchmen =
 *    "would the collector find anything", INCLUDING a power present by name.
 *  - `effectMeta` label chains differ by one legacy link (`effect.label`),
 *    parameterized below rather than silently unioned.
 *  - henchmen's seenItems dedupe, influence-reaction pass and NAME_PRESENCE
 *    reads; equipment's abilities-bridge pass.
 */
import { ladderLevel } from "./actor-read.mjs";
import { locOr } from "./util.mjs";
import { rankOf } from "./capabilities.mjs";
import { resolveLevelValue, scopeApplies } from "./vocab.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {{key?: unknown, type?: unknown, value?: unknown, priority?: unknown, phase?: unknown}} EffectChange A change as the records hold it. */
/** @typedef {{documentName?: string, parent?: EffectParent | null, actor?: EffectParent | null}} EffectParent A document an effect sits on, as the walk to its actor reads it. */
/** @typedef {{label?: string | null, condition?: string | null, target?: string | null}} EffectMetaFlags The fields of this module's flag scope an effect's label reads. */
/** @typedef {{disabled?: boolean, changes?: Iterable<EffectChange> | null, name?: string | null, label?: string | null, flags?: object, parent?: EffectParent | null}} ScanEffect An active effect, or the plain object standing for it. */
/** @typedef {import("./library.mjs").LibraryDoc & {id: string}} ScanItem An item as the ability scan reads it. */
/** @typedef {{appliedEffects?: ScanEffect[] | null, effects?: Iterable<ScanEffect> | null}} ScanActor An actor, or the plain object standing for it. */
/** @typedef {{items?: Iterable<ScanItem>}} AbilityActor An actor, or the plain object standing for it, as the ability scan reads its items. */
/** @typedef {(effect: ScanEffect, change: EffectChange) => boolean} AdmitChange */
/** @typedef {{admit?: AdmitChange | undefined}} AdmitOptions */
/** @typedef {{effect: ScanEffect, change: EffectChange}} ScannedChange */
/** @typedef {{effect: ScanEffect, change: EffectChange, type: string, value: number}} NumericStep */
/** @typedef {{CONST?: {ACTIVE_EFFECT_CHANGE_TYPES?: Record<string, unknown>, ACTIVE_EFFECT_CHANGE_PHASES?: readonly string[]}, CONFIG?: {ActiveEffect?: {changeTypes?: Record<string, {defaultPriority?: unknown} | undefined>}}}} EffectGlobals The registries of Foundry this file reads, which its types leave out. */
/** @typedef {{itemId: string, index: number, label: string, value: number, situational: boolean, condition: string|null, tones: string[], vsKinds: string[], unaudited: boolean}} AbilityModifier */

/**
 * The Foundry registries of change types and phases, read at call time.
 * @returns {EffectGlobals}
 */
const effectGlobals = () => /** @type {EffectGlobals} */ (globalThis);

/**
 * Localize a key when the active translation has it; otherwise the text passes through unchanged (`locOr` with the key as its own fallback).
 * @param {string | null | undefined} key
 * @returns {string}
 */
const localizeKey = (key) => (key ? locOr(key, key) : "");

/** The change types Foundry applies itself, by the string each carries. */
export const CHANGE = Object.freeze({
  ADD: "add",
  SUBTRACT: "subtract",
  MULTIPLY: "multiply",
  OVERRIDE: "override",
  UPGRADE: "upgrade",
  DOWNGRADE: "downgrade",
  CUSTOM: "custom",
});

/**
 * All active effects on the actor, tolerant of Foundry version differences.
 * @param {ScanActor | null | undefined} actor
 * @returns {ScanEffect[]}
 */
export function appliedEffects(actor) {
  if (!actor) return [];
  if (Array.isArray(actor.appliedEffects)) return actor.appliedEffects;
  return Array.from(actor.effects ?? []);
}

/**
 * Build a feature's effect-metadata reader.
 * @param {string} moduleId flag scope the metadata lives under
 * @param {{legacyLabel?: boolean}} [opts] include the pre-v11 `effect.label`
 *   link in the label chain (the henchmen feature's effects read it).
 * @returns {(effect: ScanEffect) => {label: string, condition: string | null, target: string | null}}
 */
export function makeEffectMeta(moduleId, { legacyLabel = false } = {}) {
  return (effect) => {
    const scope = isRecord(effect.flags) ? effect.flags[moduleId] : undefined;
    const flags = isRecord(scope) ? /** @type {EffectMetaFlags} */ (scope) : {};
    return {
      label: flags.label ?? effect.name ?? (legacyLabel ? (effect.label ?? "") : ""),
      condition: flags.condition ? localizeKey(flags.condition) : null,
      target: flags.target ? localizeKey(flags.target) : null,
    };
  };
}

/**
 * The actor an Active Effect sits on: its parent, or the token's actor where the parent is a token's
 * ActorDelta; with `viaItem` also the owning actor of an effect that sits on an item. Null where none
 * resolves.
 * @param {{parent?: EffectParent | null} | null | undefined} effect
 * @param {{viaItem?: boolean}} [options]
 * @returns {EffectParent | null}
 */
export function effectActor(effect, { viaItem = false } = {}) {
  const parent = effect?.parent;
  if (parent?.documentName === "ActorDelta") return parent.parent?.actor ?? null;
  if (parent?.documentName === "Actor") return parent;
  if (viaItem && parent?.documentName === "Item" && parent.parent?.documentName === "Actor") return parent.parent;
  return null;
}

/**
 * A change's type; one that names none is an `add`, the field's own initial.
 * @param {EffectChange | null | undefined} change
 * @returns {string}
 */
export const changeType = (change) => (typeof change?.type === "string" && change.type ? change.type : CHANGE.ADD);

/**
 * The priority a change applies at: its own where it states one, else its
 * type's default from core's enum or from a registered type's config, else
 * zero.
 * @param {EffectChange | null | undefined} change
 * @returns {number}
 */
export function changePriority(change) {
  const own = change?.priority;
  if (typeof own === "number" && Number.isFinite(own)) return own;
  const type = changeType(change);
  const globals = effectGlobals();
  const core = globals.CONST?.ACTIVE_EFFECT_CHANGE_TYPES?.[type];
  if (typeof core === "number" && Number.isFinite(core)) return core;
  const registered = globals.CONFIG?.ActiveEffect?.changeTypes?.[type]?.defaultPriority;
  return typeof registered === "number" && Number.isFinite(registered) ? registered : 0;
}

/**
 * The place a change's phase has in Foundry's order (`initial`, then `final`):
 * every change of an earlier phase applies before any of a later one, whatever
 * their priorities. A phase nobody registered ranks with the first.
 * @param {EffectChange | null | undefined} change
 * @returns {number}
 */
function phaseRank(change) {
  const order = effectGlobals().CONST?.ACTIVE_EFFECT_CHANGE_PHASES ?? ["initial", "final"];
  const phase = change?.phase;
  return Math.max(0, order.indexOf(typeof phase === "string" ? phase : "initial"));
}

/**
 * Every enabled change on `key` with its effect, in the order Foundry
 * applies them: by phase, then priority, ties in document order. With `admit`, a change it
 * refuses is left out, as a change Foundry's own `shouldApplyChange` refuses is
 * left out of the field.
 * @param {ScanActor | null | undefined} actor
 * @param {string} key
 * @param {AdmitOptions} [options]
 * @returns {ScannedChange[]}
 */
export function orderedChanges(actor, key, { admit } = {}) {
  /** @type {ScannedChange[]} */
  const out = [];
  for (const effect of appliedEffects(actor)) {
    if (effect.disabled) continue;
    for (const change of effect.changes ?? []) {
      if (change.key === key && (!admit || admit(effect, change))) out.push({ effect, change });
    }
  }
  // The sort is stable, so equal priorities keep document order.
  return out.sort((a, b) => phaseRank(a.change) - phaseRank(b.change) || changePriority(a.change) - changePriority(b.change));
}

/**
 * The value a numeric field holds after one change: `current` unchanged when
 * the change's value is not a number or its type is not one Foundry applies
 * to numbers itself.
 * @param {number} current
 * @param {EffectChange | null | undefined} change
 * @returns {number}
 */
export function applyNumericChange(current, change) {
  const raw = change?.value;
  if (raw === null || raw === undefined || csvText(raw).trim() === "") return current;
  const delta = Number(raw);
  if (!Number.isFinite(delta)) return current;
  switch (changeType(change)) {
    case CHANGE.ADD:
      return current + delta;
    case CHANGE.SUBTRACT:
      return current - delta;
    case CHANGE.MULTIPLY:
      return current * delta;
    case CHANGE.OVERRIDE:
      return delta;
    case CHANGE.UPGRADE:
      return Math.max(current, delta);
    case CHANGE.DOWNGRADE:
      return Math.min(current, delta);
    default:
      return current;
  }
}

/**
 * What each enabled change on `key` does to the field, replayed in Foundry's
 * order from `base`: `[{ effect, change, type, value }]`, where `value` is
 * the signed step that change made. The steps sum to the field's net change,
 * so an `override` or a `multiply` reads as the shift it actually caused and
 * a `subtract` reads negative. A change that moves nothing is left out.
 * @param {ScanActor | null | undefined} actor
 * @param {string} key
 * @param {{base?: number} & AdmitOptions} [options] `base` is the
 *   field's value before any effect (a modifier domain no field backs starts
 *   from zero); `admit` is `orderedChanges`'s.
 * @returns {NumericStep[]}
 */
export function activeNumericChanges(actor, key, { base = 0, admit } = {}) {
  /** @type {NumericStep[]} */
  const out = [];
  let current = typeof base === "number" && Number.isFinite(base) ? base : 0;
  for (const { effect, change } of orderedChanges(actor, key, { admit })) {
    const next = applyNumericChange(current, change);
    const value = next - current;
    if (!Number.isFinite(value) || value === 0) continue;
    out.push({ effect, change, type: changeType(change), value });
    current = next;
  }
  return out;
}

/**
 * The net shift every enabled change on `key` makes to the field, from `base`; `admit` is `orderedChanges`'s.
 * @param {ScanActor | null | undefined} actor
 * @param {string} key
 * @param {number} [base]
 * @param {AdmitOptions} [options]
 * @returns {number}
 */
export function netNumericChange(actor, key, base = 0, { admit } = {}) {
  return activeNumericChanges(actor, key, { base, admit }).reduce((sum, step) => sum + step.value, 0);
}

/**
 * A CSV value as text: text and figures as they are, a list joined by commas, anything else blank.
 * @param {unknown} value
 * @returns {string}
 */
function csvText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return Array.isArray(value) ? value.join(",") : "";
}

/**
 * The tokens of a CSV value: trimmed, lowercased, empties dropped.
 * @param {unknown} value
 * @returns {string[]}
 */
export const csvTokens = (value) =>
  csvText(value)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

/**
 * The change types that put a grant's tokens into a CSV flag.
 * @type {Set<string>}
 */
const GRANTING = new Set([CHANGE.ADD, CHANGE.OVERRIDE, CHANGE.CUSTOM]);

/**
 * The CSV tokens (lowercased) in force on `key`, in priority order: `add`,
 * `override` and `custom` put their tokens in and `subtract` takes them out,
 * so a subtract reaches only the grants priced at or below it. Any other type
 * leaves the set alone. An override joins the set rather than replacing it:
 * every grant written as one still grants (docs/lib/DECISIONS.md, "A CSV grant
 * is a union").
 * @param {ScanActor | null | undefined} actor
 * @param {string} key
 * @returns {Set<string>}
 */
export function csvFlagSet(actor, key) {
  /** @type {Set<string>} */
  const out = new Set();
  for (const { change } of orderedChanges(actor, key)) {
    const type = changeType(change);
    if (GRANTING.has(type)) for (const token of csvTokens(change.value)) out.add(token);
    else if (type === CHANGE.SUBTRACT) for (const token of csvTokens(change.value)) out.delete(token);
  }
  return out;
}

/**
 * The one token in force on a flag that holds a single value, lowercased, or
 * null. In priority order each change that grants (`add`, `override`,
 * `custom`) makes its first token the value, so the highest-priced one stands,
 * and a `subtract` naming the value clears it.
 * @param {ScanActor | null | undefined} actor
 * @param {string} key
 * @returns {string | null}
 */
export function csvFlagValue(actor, key) {
  /** @type {string | null} */
  let out = null;
  for (const { change } of orderedChanges(actor, key)) {
    const type = changeType(change);
    const tokens = csvTokens(change.value);
    const [first] = tokens;
    if (GRANTING.has(type) && first !== undefined) out = first;
    else if (type === CHANGE.SUBTRACT && out && tokens.includes(out)) out = null;
  }
  return out;
}

/**
 * Sum of the always-on (non-situational) modifier values.
 * @param {{situational?: boolean, value: number}[]} mods
 * @returns {number}
 */
export function sumModifiers(mods) {
  return mods.filter((m) => !m.situational).reduce((sum, m) => sum + m.value, 0);
}

/**
 * The typed modifiers an actor's abilities carry for one target, as the
 * importer materializes them from the page (`item.flags["acks-extras"].extras
 * .effects`, type `modifier`): no Active Effect needed. A level value resolves
 * against the actor's class level. The effect's scope (target kinds,
 * alignment, tones, optional rule) is judged by `scopeApplies` against what
 * the reader knows of the roll (`scope`): a scope that fails drops the
 * modifier, and one the reader cannot settle makes it situational, as a
 * free-text `condition` does. `tones` and `vsKinds` come back for the reader
 * to say what an unsettled scope waits on, and `unaudited` for a reader that
 * offers a draft entry's value rather than applying it. Items in
 * `skipItemIds` are left out, so an item whose own Active Effect carries the
 * key stands aside for it. A value that does not resolve to a non-zero number
 * is no modifier. Only modifiers on the subject `appliesTo` names are read
 * (a spec that names none is the character's own), so a penalty an ability
 * imposes on its victims never reads as one its holder suffers. A ladder
 * keyed on rank reads the holder's rank: the count of same-named copies.
 * @param {AbilityActor | null | undefined} actor
 * @param {string} target - a `MODIFIER_TARGETS` key
 * @param {{skipItemIds?: Set<string>, scope?: object, appliesTo?: string}} [options] - `scope` is `scopeApplies`' `ctx`
 * @returns {AbilityModifier[]}
 */
export function abilityModifiers(actor, target, { skipItemIds = new Set(), scope = {}, appliesTo = "self" } = {}) {
  if (!actor?.items) return [];
  const ask = { actor, target, scope, appliesTo, level: ladderLevel(actor) };
  const items = [...actor.items];
  /** @type {AbilityModifier[]} */
  const out = [];
  for (const item of items) {
    if (skipItemIds.has(item.id)) continue;
    /** @type {unknown} */
    const extras = item.getFlag?.("acks-extras", "extras") ?? item.flags?.["acks-extras"]?.["extras"];
    const effects = isRecord(extras) ? extras["effects"] : undefined;
    if (!isRecord(extras) || !Array.isArray(effects)) continue;
    const unaudited = Boolean(extras["unaudited"]);
    /** @type {unknown[]} */
    const rows = effects;
    rows.forEach((effect, index) => {
      const modifier = modifierOf(effect, { item, index, unaudited }, ask);
      if (modifier) out.push(modifier);
    });
  }
  return out;
}

/** @typedef {{type?: unknown, target?: unknown, appliesTo?: unknown, value?: unknown, condition?: string | null, tones?: unknown, vsKinds?: unknown}} AbilityEffect One typed effect of an ability's extras. */

/**
 * The modifier one entry of an ability's `effects` makes for `ask`, or null where it is not a modifier on that target and subject, its scope fails, or its value is not a non-zero number.
 * @param {unknown} raw
 * @param {{item: ScanItem, index: number, unaudited: boolean}} at the ability and the entry's place in it
 * @param {{actor: AbilityActor, target: string, scope: object, appliesTo: string, level: number}} ask
 * @returns {AbilityModifier | null}
 */
function modifierOf(raw, { item, index, unaudited }, { actor, target, scope, appliesTo, level }) {
  if (!isRecord(raw)) return null;
  const effect = /** @type {AbilityEffect} */ (raw);
  if (effect.type !== "modifier" || effect.target !== target) return null;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a blank subject names none, as a missing one does
  if ((effect.appliesTo || "self") !== appliesTo) return null;
  const verdict = scopeApplies(effect, scope);
  if (!verdict.applies && !verdict.undetermined) return null;
  const value = verdict.sign * Number(resolveLevelValue(effect.value, level, { level, rank: rankOf(actor, item) }));
  if (!Number.isFinite(value) || value === 0) return null;
  return {
    itemId: item.id,
    index,
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an unnamed item falls back to the target
    label: item.name || target,
    value,
    situational: Boolean(effect.condition) || verdict.undetermined,
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a blank condition is none
    condition: effect.condition || null,
    tones: Array.isArray(effect.tones) ? effect.tones.map(String) : [],
    vsKinds: Array.isArray(effect.vsKinds) ? effect.vsKinds.map((kind) => String(kind).toLowerCase()) : [],
    unaudited,
  };
}
