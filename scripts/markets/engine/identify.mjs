/* global game, foundry, Hooks, ChatMessage */
/**
 * Magic-item identification (JJ ch.4 "Identifying Magic Items"): the method
 * ladder, automated. Each method checks what the identifier IS (proficient,
 * casting, merely brave), rolls where the book rolls, and advances the
 * item's `identified` state — `partial` (recognized, method of use, or the
 * combat bonus) or `full` (magic research: exact charges, command words,
 * every property). A failed throw cannot be retried until the identifier
 * gains a level (recorded per method and identifier on the item).
 *
 * Any qualified creature may identify — the party's own characters or their
 * henchmen and hirelings; the caller picks the identifier.
 *
 * The ladder's printed thresholds (the research caster level, the tiers
 * Magical Engineering reaches, the dabbling backfire band) are read from the
 * imported identification table; a method that needs one the table did not
 * yield is not offered, and `methodGaps` says why. A proficiency throw's
 * target is the one the identifier's own imported ability item prints, never
 * a default.
 */
import { MODULE_ID, LANG, ITEM_FLAG, HOOKS } from "../constants.mjs";
import { identification, printedError, tableLabel } from "./printed.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { inBackfireBand } from "../rules/identification.mjs";
import { getLevel } from "../../henchmen/acks-adapter.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { abilitiesNamed, abilityRank } from "../../lib/capabilities.mjs";
import { askThrow, asksBoard, editedThrow, savedChange } from "../../lib/throw-dialog.mjs";
import { isMagical, magicKindOf, markIdentified } from "../../lib/item-model.mjs";
import { judgesAndOwners } from "../../lib/util.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { rollThrow, autoVerdict } from "../../lib/throws.mjs";

const flagOf = (item) => item.getFlag(MODULE_ID, ITEM_FLAG) ?? {};

/** True when the actor can conduct magic research: the printed caster level, or Loremastery. */
function canResearch(actor, { researchCasterLevel }) {
  if (abilityRank(actor, "Loremastery") > 0) return true;
  const casts = actor.items.some((i) => i.type === ITEM_TYPE.spell);
  return casts && researchCasterLevel !== null && getLevel(actor) >= researchCasterLevel;
}

/**
 * The proficiency-throw target the identifier's own ability item prints, read
 * through the abilities feature (`rollsOf` and `targetOf`, so the figure is the
 * one at the character's rank with its standing bonuses), or null when the
 * identifier has no such item, the item states no throw figure, or the
 * abilities feature is not loaded. The `identify` throw is read first, else the
 * first "roll this or higher" throw that resolves; a flat figure of zero or
 * less is the importer's "no number read" mark and is no figure.
 */
function throwTarget(actor, abilityName) {
  const api = globalThis.acksExtras?.abilities;
  if (!api?.rollsOf || !api?.targetOf) return null;
  const ability = abilitiesNamed(actor, abilityName)[0];
  if (!ability) return null;
  const rolls = (api.rollsOf(ability) ?? []).filter((r) => (r?.rollType || "above") === "above");
  const ordered = [...rolls.filter((r) => r.key === "identify"), ...rolls.filter((r) => r.key !== "identify")];
  for (const roll of ordered) {
    const flat = typeof roll.target === "number" ? roll.target : (roll.target?.kind ?? "flat") === "flat" ? roll.target?.flat : undefined;
    if (flat !== undefined && !(Number(flat) > 0)) continue;
    const target = Number(api.targetOf(roll, actor, ability));
    if (target > 0) return target;
  }
  return null;
}

/**
 * The method ladder. `applies(flag, item, printed)` gates on the ITEM
 * (kind/rarity); `qualifies(actor, printed)` on the IDENTIFIER; `throwOf`
 * names the die (null = automatic); `depth` is what success grants; `needs`
 * lists the printed identification values the method cannot run without;
 * `recognizes` marks a method that names what the item IS, so a disguised
 * name is lifted after it (`identify-reveal.mjs`).
 */
export const METHODS = Object.freeze({
  trialUse: {
    /** Any item. */
    applies: () => true,
    /** Any identifier. */
    qualifies: () => true,
    throwOf: null,
    depth: "partial",
    risky: true, // curses and poisons fire on trial
  },
  sipPotion: {
    /** Potions only. */
    applies: (f, item) => magicKindOf(item) === "potion",
    /** Any identifier. */
    qualifies: () => true,
    throwOf: null,
    depth: "full",
    risky: true,
  },
  weaponBonus: {
    /** Weapons and armor only. */
    applies: (f, item) => item.type === ITEM_TYPE.weapon || item.type === ITEM_TYPE.armor,
    /** Any identifier. */
    qualifies: () => true, // proficiency with the weapon is the Judge's call
    throwOf: null,
    depth: "partial",
    risky: true,
  },
  alchemy: {
    /** Potions only. */
    applies: (f, item) => magicKindOf(item) === "potion",
    /** An identifier with the Alchemy proficiency. */
    qualifies: (actor) => abilityRank(actor, "Alchemy") > 0,
    throwOf: "Alchemy",
    depth: "full",
  },
  arcaneDabbling: {
    /** Miscellaneous magic items and scrolls. */
    applies: (f, item) => ["misc", "scroll"].includes(magicKindOf(item)),
    /** An identifier with the Arcane Dabbling proficiency. */
    qualifies: (actor) => abilityRank(actor, "Arcane Dabbling") > 0,
    throwOf: "Arcane Dabbling",
    depth: "partial",
    backfires: true, // the printed band of the unmodified die backfires
    needs: ["dabblingBackfire"],
  },
  magicalEngineering: {
    /** Items whose rarity is one of the imported engineering tiers. */
    applies: (f, item, printed) => printed.engineeringTiers.has(f.rarity ?? "common"),
    /** An identifier with the Magical Engineering proficiency. */
    qualifies: (actor) => abilityRank(actor, "Magical Engineering") > 0,
    throwOf: "Magical Engineering",
    depth: "partial",
    recognizes: true,
    needs: ["engineeringTiers"],
  },
  loremastery: {
    /** Items whose rarity is outside the imported engineering tiers. */
    applies: (f, item, printed) => !printed.engineeringTiers.has(f.rarity ?? "common"),
    /** An identifier with the Loremastery proficiency. */
    qualifies: (actor) => abilityRank(actor, "Loremastery") > 0,
    throwOf: "Loremastery",
    depth: "partial",
    recognizes: true,
    needs: ["engineeringTiers"],
  },
  magicResearch: {
    /** Any item. */
    applies: () => true,
    qualifies: canResearch,
    throwOf: "Magic Research",
    depth: "full",
  },
});

const DEPTH_ORDER = { none: 0, partial: 1, full: 2 };

/** Whether every printed value a method needs was imported. */
const supported = (spec, printed) => (spec.needs ?? []).every((key) => printed[key] != null);

/** Methods this identifier could attempt on this item right now. */
export function availableMethods(item, identifier) {
  const f = flagOf(item);
  if (!isMagical(item)) return [];
  const tried = f.triedAt ?? {};
  const printed = identification();
  return Object.entries(METHODS)
    .filter(([, m]) => supported(m, printed))
    .filter(([, m]) => m.applies(f, item, printed))
    .filter(([, m]) => m.qualifies(identifier, printed))
    .filter(([key, m]) => {
      if (!m.throwOf) return true;
      if (throwTarget(identifier, m.throwOf) === null) return false;
      const at = tried[`${key}:${identifier.id}`];
      return at == null || getLevel(identifier) > at;
    })
    .map(([key]) => key);
}

/**
 * The methods this identifier is qualified for but cannot be offered, with
 * the reason: `table` (an identification value is not imported; `table` names
 * it) or `target` (the identifier's ability item prints no throw target;
 * `ability` names the proficiency).
 * @returns {{method: string, why: "table"|"target", table?: string, ability?: string}[]}
 */
export function methodGaps(item, identifier) {
  if (!isMagical(item)) return [];
  const f = flagOf(item);
  const printed = identification();
  const gaps = [];
  for (const [method, m] of Object.entries(METHODS)) {
    if (!m.qualifies(identifier, printed)) continue;
    if (!supported(m, printed)) {
      gaps.push({ method, why: "table", table: tableLabel("identifyProse") });
    } else if (m.applies(f, item, printed) && m.throwOf && throwTarget(identifier, m.throwOf) === null) {
      gaps.push({ method, why: "target", ability: m.throwOf });
    }
  }
  return gaps;
}

/**
 * One identification attempt. Automatic methods (trial by use, sipping, a
 * day's training with a blade) always advance the state — their price is
 * paid in the fiction (curses fire, poison bites); the card says so.
 * `edit` is what a hand changed about the throw (`askIdentify`).
 * @param {Item} item
 * @param {{identifier: Actor, method: string, edit?: import("../../lib/throw-dialog.mjs").ThrowEdit|null}} press
 */
async function attempt(item, { identifier, method, edit = null }) {
  const f = flagOf(item);
  const spec = METHODS[method];
  if (!isMagical(item) || !spec) return { error: "noMethod" };
  const printed = identification();
  if (!supported(spec, printed)) return printedError("identifyProse");
  if (!spec.applies(f, item, printed)) return { error: "notApplicable" };
  if (!spec.qualifies(identifier, printed)) return { error: "notQualified" };

  const current = f.identified ?? "none";
  if (DEPTH_ORDER[current] >= DEPTH_ORDER[spec.depth]) return { error: "nothingNew" };

  let success = true;
  let detail = game.i18n.localize(`${LANG}.identify.automatic`);
  if (spec.throwOf) {
    const tried = f.triedAt ?? {};
    const gate = tried[`${method}:${identifier.id}`];
    if (gate != null && getLevel(identifier) <= gate) return { error: "mustLevel" };
    const ability = abilityOf(method);
    const figured = throwTarget(identifier, ability);
    if (figured === null) return { error: "noTarget", ability };
    const { asked, target, changed } = editedThrow({ target: figured }, edit, savedChange(identifier, savedIdOf(method)));
    const { natural, total } = await rollThrow({ asked });
    if (spec.backfires && inBackfireBand(natural, printed.dabblingBackfire)) {
      success = false;
      detail = game.i18n.format(`${LANG}.identify.backfire`, { natural });
    } else {
      // Only a qualified identifier reaches the throw, so the succeeding edge applies.
      success = autoVerdict(natural, { proficient: true }) ?? total >= target;
      detail = `d20 ${total} vs ${target}+`;
    }
    if (changed) detail += `<br>${foundry.utils.escapeHTML(changed)}`;
    if (!success) {
      await item.setFlag(MODULE_ID, ITEM_FLAG, {
        ...f,
        triedAt: { ...tried, [`${method}:${identifier.id}`]: getLevel(identifier) },
      });
    }
  }

  if (success) {
    await item.setFlag(MODULE_ID, ITEM_FLAG, markIdentified(f, spec.depth));
  }

  const lines = [
    `<strong>${game.i18n.format(`${LANG}.identify.attemptLine`, {
      identifier: identifier.name,
      method: game.i18n.localize(`${LANG}.identify.method.${method}`),
      name: item.name,
    })}</strong>`,
    detail,
    success
      ? game.i18n.format(`${LANG}.identify.result.${spec.depth}`, { name: item.name })
      : game.i18n.localize(`${LANG}.identify.failed`),
    spec.risky ? game.i18n.localize(`${LANG}.identify.riskNote`) : null,
  ].filter(Boolean);
  const whisper = judgesAndOwners(item.actor);
  await ChatMessage.create({
    content: `<div class="acks-extras-markets-receipt">${lines.join("<br>")}</div>`,
    whisper,
    speaker: item.actor ? ChatMessage.getSpeaker({ actor: item.actor }) : undefined,
  });

  if (success) Hooks.callAll(HOOKS.IDENTIFIED, { item, identifier, method, depth: spec.depth });
  return { ok: true, success, depth: success ? spec.depth : current, detail };
}

/**
 * The proficiency a method's throw is made on; null for a method that throws nothing.
 * @param {string} method
 * @returns {string|null}
 */
const abilityOf = (method) => /** @type {Record<string, {throwOf: string|null}|undefined>} */ (METHODS)[method]?.throwOf ?? null;

/** The id a saved change to a method's throw is kept under on the identifier. */
const savedIdOf = (method) => `identify-${method}`;

/**
 * The override board of a method's throw. A method that throws nothing has no
 * figure to change, so a right click on it does nothing.
 * @param {{identifier: Actor, method: string, event: unknown}} press
 * @returns {Promise<import("../../lib/throw-dialog.mjs").ThrowEdit|null>} null when nothing is to be attempted
 */
export async function askIdentify({ identifier, method, event }) {
  if (!asksBoard(event)) return {};
  const ability = abilityOf(method);
  if (!ability) return null;
  return askThrow({ title: game.i18n.localize(`${LANG}.identify.header`), name: identifier.name, source: ability, target: throwTarget(identifier, ability), holder: identifier, id: savedIdOf(method), event });
}

/** `attempt` behind the `identify` set's load; unloaded, it answers `{error: "tablesUnloaded"}`. */
export const identifyAttempt = marketSets.identify.command(attempt, { refuse: refuseAnswer });

/**
 * Candidate identifiers a user may act through: the actors they may act as
 *  (`actingActors`), a hireling among them where the seat owns it (a sage in
 *  the retinue identifies as well as a PC).
 */
export function candidateIdentifiers() {
  return actingActors();
}
