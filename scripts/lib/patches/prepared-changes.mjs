/* global CONFIG, foundry */
/**
 * Core patch: a feature presents Active Effect changes to an actor's
 * preparation before the effect that stores them has been written.
 *
 * Foundry prepares an actor before an item write's hooks run and resolves the
 * writer's promise after them, while an effect this module maintains from the
 * items (the equipment loadout) is rewritten one round trip later. A reader
 * that awaits the write and reads a prepared figure then sees the items as they
 * are with the effect as it was. A veto-only seam (`shouldApplyChange`,
 * `isSuppressed`) can refuse a stored change and cannot add one that is not
 * stored yet, so this owns the one method that reads the changes in,
 * `Actor#applyActiveEffects`.
 *
 * A provider, `(actor) => {effect, changes} | null`, answers the changes to
 * apply in the place of the effect it names, in `changes` shape with a `phase`
 * where change models carry one:
 * - with `effect` (the stored one), its changes are replaced by `changes` for
 *   the one call, in place, and put back after it, so every other reader of the
 *   effect sees what is stored; `changes` empty hides the stored ones;
 * - with `effect` null, each change is applied after the call in priority order
 *   through the same `ActiveEffect.applyChange` core's loop uses, and its
 *   result merged into `overrides`.
 * Only the `initial` phase is touched; every other phase is core's alone. A
 * provider that throws stands aside: the stored effect applies, and the error
 * is logged once for that provider. This file is the one owner of the wrapped
 * method.
 */
import { MODULE_ID } from "../constants.mjs";
import { applyNumericChange } from "../effect-scan.mjs";

/** The wrapped method's path, as libWrapper takes it. */
const TARGET = "CONFIG.Actor.documentClass.prototype.applyActiveEffects";

/** The phase this patch acts in: the one that runs while an actor's embedded documents prepare. */
const PHASE = "initial";

/** The registered providers, in registration order. */
const providers = [];

/** The providers whose failure has been logged. */
const reported = new WeakSet();

/**
 * Register a provider of prepared changes (file header).
 * @param {(actor: Actor) => ({effect: ActiveEffect|null, changes: object[]}|null)} provider
 * @returns {() => void} unregisters it
 */
export function registerPreparedChanges(provider) {
  providers.push(provider);
  return () => {
    const at = providers.indexOf(provider);
    if (at >= 0) providers.splice(at, 1);
  };
}

/** What each provider answers for the actor, a failing one left out. */
function stands(actor) {
  const found = [];
  for (const provider of providers) {
    try {
      const answer = provider(actor);
      if (answer && Array.isArray(answer.changes)) found.push(answer);
    } catch (err) {
      if (reported.has(provider)) continue;
      reported.add(provider);
      console.error(`${MODULE_ID} | a provider of prepared changes failed; the stored effect applies`, err);
    }
  }
  return found;
}

/**
 * What the providers hold for one numeric field right now, for a reader that
 * runs after the apply (core derives the load from the prepared actor, once
 * the spliced changes are put back): the effects whose stored changes a
 * provider replaces, and the net of the changes it holds at `key`. A reader
 * that sums an effect scan leaves those effects out and adds `net`.
 * @param {Actor} actor
 * @param {string} key
 * @returns {{replaced: Set<ActiveEffect>, net: number}}
 */
export function heldNetAt(actor, key) {
  const replaced = new Set();
  let net = 0;
  for (const { effect, changes } of stands(actor)) {
    if (effect) replaced.add(effect);
    for (const change of changes) if (change?.key === key) net += applyNumericChange(0, change);
  }
  return { replaced, net };
}

/** Apply changes no stored effect carries, as core's loop applies them, and merge what they set into `overrides`. */
function applyLoose(actor, changes) {
  const ActiveEffect = foundry.documents.ActiveEffect.implementation;
  const copies = changes.filter((c) => c?.key).map((c) => foundry.utils.deepClone(c));
  copies.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  ActiveEffect._shimChanges?.(copies);
  const overrides = {};
  for (const change of copies) {
    try {
      const result = ActiveEffect.applyChange(actor, change, { replacementData: {} });
      if (foundry.utils.isPlainObject(result)) Object.assign(overrides, result);
    } catch (err) {
      console.error(`${MODULE_ID} | a held change to ${change.key} could not be applied`, err);
    }
  }
  foundry.utils.mergeObject(actor.overrides, foundry.utils.expandObject(overrides));
}

/** WRAPPER form: the providers' changes go in for the `initial` phase and out again. */
function onApplyActiveEffects(wrapped, phase, ...rest) {
  if (phase !== PHASE || !providers.length) return wrapped(phase, ...rest);
  const spliced = [];
  const loose = [];
  for (const { effect, changes } of stands(this)) {
    const stored = effect?.system?.changes;
    if (Array.isArray(stored)) {
      spliced.push({ stored, kept: stored.slice() });
      stored.splice(0, stored.length, ...changes);
    } else loose.push(...changes);
  }
  try {
    wrapped(phase, ...rest);
  } finally {
    for (const { stored, kept } of spliced) stored.splice(0, stored.length, ...kept);
  }
  if (loose.length) applyLoose(this, loose);
}

let installed = false;

/**
 * Install at `init`, before the first actor prepares. Unconditional and
 * settingless. A missing method leaves preparation as Foundry has it, with a
 * warning.
 */
export function installPreparedChangesPatch() {
  if (installed) return;
  const proto = CONFIG?.Actor?.documentClass?.prototype;
  if (typeof proto?.applyActiveEffects !== "function") {
    console.warn(`${MODULE_ID} | no Actor#applyActiveEffects to wrap; a change held ahead of its effect's write does not reach the actor.`);
    return;
  }
  installed = true;
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, TARGET, onApplyActiveEffects, "WRAPPER");
    return;
  }
  const core = proto.applyActiveEffects;
  proto.applyActiveEffects = function (...args) {
    return onApplyActiveEffects.call(this, (...inner) => core.apply(this, inner), ...args);
  };
}
