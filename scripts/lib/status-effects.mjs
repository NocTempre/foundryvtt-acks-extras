/* global CONFIG, Hooks, game, ui */
/**
 * Conditions on the table: the status effects a token can carry, and the
 * seams that put their math on a roll (RR 291-303, 507-515).
 *
 * The palette is the catalogue in `conditions.mjs` and three states the engine
 * needs beside it, in the order and with the additions the Judge arranged
 * (`status-palette.mjs`). The system's own conditions and combat states are
 * registered beside it from `CONFIG.ACKS`, and Foundry's generic list is off
 * it until the system's setting or the Judge puts a status back. This module
 * is the one writer of `CONFIG.statusEffects`. A figure the system's own
 * condition effect applies rides on that effect: the palette registers the
 * system's entry for the id, `system.changes` included, and the roll that
 * reaches a creature the system's effect does not (a monster's Armor Class and
 * saving throw) reads the effect's step (`conditionSteps`). A status that
 * implies others (a charge's disorder, a slumber's blindness) is registered as
 * one entry naming every status it brings, with a static id, so Foundry builds
 * the one effect that carries them all and reads them off `actor.statuses`; one
 * that brings a condition carrying changes also has its own changes followed by
 * the brought condition's. A wrap of Foundry's `shouldApplyChange`
 * (`countsOnce`) keeps one condition's change from applying twice. Every other
 * figure of a condition's row is stored on the condition's own effect as a
 * `custom` change that applies nothing (`condition-figures.mjs`), and each roll
 * reads the roller's statuses and those stored figures, and the target's for an
 * attack, at the moment it is made: no roll reads a table. A condition applies
 * its math whoever created the effect that carries it; a figure imported later
 * reaches conditions already in place on the next toggle or write of the table
 * (`condition-figure-effects.mjs`).
 *
 * Rolls the system makes from stored fields (saving throws, adventuring
 * throws, morale, the surprise roll, core's own attack) take the figure as a
 * shift of that field held only across the synchronous read, then put back:
 * the roll sees it and no document ever stores it.
 */
import { MODULE_ID, LANG_PREFIX, STATES_LOST_HOOK, TURN_BEGAN_HOOK, TURN_ENDED_HOOK, FLAG_TURN_LIFE, FLAG_TURN_MARK } from "./constants.mjs";
import { markLifts, readTurnLife, turnLifeStep, turnEdges } from "./turn-life.mjs";
import { endedBy } from "./ends-on.mjs";
import { expectTables } from "./tables.mjs";
import { signed } from "./frame-model.mjs";
import { elementOf, isPrimaryGM, makeLoc, numOrNull, seededId } from "./util.mjs";
import { saveKindOf } from "./actor-compat.mjs";
import { fightOf, sizeRank } from "./actor-read.mjs";
import { registerDeeds, spendStates } from "./deed-states.mjs";
import { addAttackContributor, attackInFlight, isSpellCarrier, POST_ATTACK_HOOK } from "./patches/attack-throw.mjs";
import { setUnclaimedCastGate } from "./patches/spell-use.mjs";
import { CONDITION_STEP_KEYS, acStepsCounted, conditionSteps, countsOnce, kindedLabel, moraleShift, sheetSaveShift, stepLabel, sumSteps, tellRollMods } from "./roll-mods.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { settleDirection } from "./attack-side.mjs";
import { impliedStatuses } from "./held-condition.mjs";
import { ensureFiguresFor, installConditionFigures } from "./condition-figure-effects.mjs";
import { figureValuesOf } from "./condition-figure-keys.mjs";
import {
  ATTACK_KINDS, CONDITIONS, CONDITIONS_DOC, CONDITIONS_TABLE, STACKS_FLAG,
  conditionNameKey, systemEntryOf,
  attackBars, attackMath, conditionSet, forbiddenBy, ownStatuses, rollMath, speedMath, subjectOf, endingAt, endingAtTurn, giverOf, lostTo,
} from "./conditions.mjs";
import { isArranged, normalizePalette, resolvePalette } from "./status-palette.mjs";
import { sideOfPool, sumOfParts, surpriseAgainst } from "./surprise-parts.mjs";
import { notifyGuidance } from "./notify.mjs";
import { withLegacyRollModes } from "./legacy-roll-modes.mjs";
import { pathOf, registerTurnPaths } from "./turn-path.mjs";
import { withNaturalDie } from "./patches/system-throw.mjs";
import { readSave } from "./saves.mjs";

/** The system's own marker for a defeated combatant, kept as Foundry names it. */
export const STATUS_DEAD = "dead";
/** Foundry's invisibility status, which its detection modes read. */
export const STATUS_INVISIBLE = "invisible";

/** The i18n key naming one condition: the system's for an id it ships, the module's otherwise (`conditions.mjs`). */
export { conditionNameKey };

/**
 * The palette entries that are not Appendix B conditions: each is here because
 * the tracker, the detection modes or the senses model reads its id.
 */
const STATES = Object.freeze([
  { id: STATUS_DEAD, name: "EFFECT.StatusDead", img: "icons/svg/skull.svg" },
  { id: STATUS_INVISIBLE, name: "EFFECT.StatusInvisible", img: "icons/svg/invisible.svg" },
]);

/**
 * The Foundry status ids the system keeps on its list whatever its "Include
 * Foundry core status effects" setting says. Mirrors `KEPT_CORE_STATUS_IDS` in
 * the system's `module/status-effects.mjs`, which is module-private. The system
 * passes Foundry's entries for them on unchanged, and Foundry's token HUD hides
 * only an entry whose `hud` is `false`, so they show on the HUD; the palette
 * has them on by default for the same reason.
 */
const SYSTEM_KEPT_STATUS_IDS = Object.freeze(["dead", "invisible", "fly", "burrow", "hover"]);

/** The system's world setting that keeps Foundry's own statuses on its list. */
const SYSTEM_CORE_STATUSES_SETTING = "core-status-effects";

const ROLL_PREFIX = `${LANG_PREFIX}.conditionRoll`;
const loc = makeLoc(ROLL_PREFIX);
const nameOf = (id) => game.i18n.localize(conditionNameKey(id));

/* -------------------------------------------- */
/*  The palette                                  */
/* -------------------------------------------- */

/** The world setting that holds the Judge's arrangement of the palette. */
export const STATUS_PALETTE_SETTING = "statusPalette";

/** What `CONFIG.statusEffects` held when this module took the palette, by id. */
const foreignAtInit = new Map();
/** What another package registered after that, by id. */
const foreignSince = new Map();
/** The ids this module last wrote to `CONFIG.statusEffects`. */
const written = new Set();
let paletteTaken = false;

/** The stored arrangement; an empty one where the setting cannot be read. */
function storedPalette() {
  try {
    return game.settings.get(MODULE_ID, STATUS_PALETTE_SETTING) ?? {};
  } catch {
    return {};
  }
}

/** True when the system's setting keeps Foundry's own statuses on its list; false where it cannot be read. */
function systemKeepsFoundryStatuses() {
  try {
    return game.settings.get("acks", SYSTEM_CORE_STATUSES_SETTING) === true;
  } catch {
    return false;
  }
}

/**
 * The static `_id` of the one effect Foundry builds for a status that brings
 * others: 16 letters and digits, a pure function of the status id, so every
 * client and every session finds the same effect (`Actor#toggleStatusEffect`
 * and the token HUD look the effect up by it). Effects are stored under it, so
 * its outputs never change.
 *
 * @param {string} statusId
 * @returns {string}
 */
export function conditionEffectId(statusId) {
  return seededId(statusId);
}

/** The Active Effect changes of one entry of the system's condition list, copied. */
const entryChanges = (entry) => Array.from(entry?.system?.changes ?? []).map((change) => ({ ...change }));

/**
 * The conditions status `id` brings that carry changes in the system's list: its
 * catalogue `implies` narrowed to the ids whose entry (`entries`, by id) carries
 * changes. Empty when `id` brings none, or when its own closure takes away
 * acting, since no roll a brought change reaches can then be made.
 */
function broughtWithChanges(id, entries) {
  const brought = (CONDITIONS[id]?.implies ?? []).filter((other) => entryChanges(entries.get(other)).length);
  if (!brought.length || forbiddenBy(conditionSet([id]), "act").length) return [];
  return brought;
}

/**
 * Every status the palette can offer, with where it comes from and whether it
 * is on the palette before the Judge arranges anything.
 *
 * The catalogue, the engine's states and the Judge's own statuses are always
 * registered, because code toggles them by id. A catalogue id the system ships
 * (`CONFIG.ACKS`) takes the system's name and image and carries its entry as
 * data, under "condition" (under "system" for the tracker's `readied` and
 * `delayed`, which are on the palette by default); a row marked `state` is
 * filed under "state" with the module's own name and image. The system's other
 * combat states and conditions are registered too, because its tracker and its
 * macros toggle them by id, and are off the palette until the Judge puts them
 * on, carrying the system's own effect `changes`. The statuses Foundry and
 * earlier packages offered are registered only while they are on the palette,
 * and Foundry's are on it by default exactly when the system's setting keeps
 * them; the few the system keeps whatever that setting says
 * (`SYSTEM_KEPT_STATUS_IDS`) are registered and on the palette by default, as
 * the system shows them. A status another package registered after this module took the
 * palette is on it by default and stays registered off it. An id already
 * offered is not offered a second time, so the catalogue's entry stands where
 * the system names the same condition: an effect made from the palette holds
 * the system's `changes`, which is where those figures are applied. A
 * catalogue status that implies others names every status it brings (its
 * closure, which Foundry reads off `actor.statuses` for blindness and
 * detection) and takes a static `_id` (`conditionEffectId`), so one toggle
 * makes the one effect holding all of them. One that brings a condition
 * carrying changes (`broughtWithChanges`) also carries its own changes
 * followed by each brought entry's; the set is derived from the catalogue and
 * the system's list.
 *
 * @param {object} [setting]  the arrangement whose Judge-made statuses to include
 * @returns {import("./status-palette.mjs").KnownStatus[]}
 */
export function knownStatuses(setting = storedPalette()) {
  // Anything on the list that this module did not write arrived from outside.
  for (const status of [...CONFIG.statusEffects]) {
    if (status?.id && !written.has(status.id)) foreignSince.set(status.id, status);
  }
  const known = [];
  const seen = new Set();
  const offer = (entry) => {
    if (!entry.id || seen.has(entry.id)) return;
    seen.add(entry.id);
    known.push(entry);
  };
  // The system's entry for an id it ships is the catalogue entry's name, image and data, so a status
  // toggled from the palette makes an effect carrying the system's changes; a catalogue id the system does
  // not ship keeps the catalogue's own name and image. The system's tracker marks the catalogue names
  // (`readied`, `delayed`) are offered under "system", on the palette by default.
  const ofCondition = new Map();
  for (const status of CONFIG.ACKS?.conditions ?? []) if (status?.id) ofCondition.set(status.id, status);
  const ofCombat = new Set((CONFIG.ACKS?.combatStates ?? []).map((status) => status?.id).filter(Boolean));
  for (const [id, c] of Object.entries(CONDITIONS)) {
    const shipped = systemEntryOf(id);
    const { hud: _hud, ...core } = shipped ?? {};
    const brought = broughtWithChanges(id, ofCondition);
    let data = shipped ? core : null;
    if (c.implies?.length) {
      data = {
        ...core,
        statuses: [...conditionSet([id])].filter((status) => status !== id),
        _id: conditionEffectId(id),
        ...(brought.length
          ? { system: { ...core.system, changes: [...entryChanges(core), ...brought.flatMap((other) => entryChanges(ofCondition.get(other)))] } }
          : {}),
      };
    }
    const source = ofCombat.has(id) ? "system" : c.state ? "state" : "condition";
    offer({ id, source, name: conditionNameKey(id), img: shipped?.img ?? c.img, defaultOn: true, keep: true, ...(data ? { data } : {}) });
  }
  for (const state of STATES) offer({ ...state, source: "state", defaultOn: true, keep: true });
  for (const c of normalizePalette(setting).custom) {
    offer({ id: c.id, source: "custom", name: c.name, img: c.img, defaultOn: true, keep: true, data: c.effect });
  }
  const outside = (source, status, defaultOn, keep) => {
    if (!status?.id) return;
    const name = status.name ?? status.label ?? status.id;
    offer({ id: status.id, source, name, img: status.img ?? status.icon, defaultOn, keep, data: status });
  };
  // Whether a status shows on the HUD is the palette's to say, so the system's own `hud` is not carried.
  const ofSystem = ({ hud: _hud, ...status }) => outside("system", status, false, true);
  for (const status of CONFIG.ACKS?.combatStates ?? []) ofSystem(status);
  for (const status of CONFIG.ACKS?.conditions ?? []) ofSystem(status);
  // The later registration first: a package that registers an id again means it.
  for (const status of foreignSince.values()) outside("foreign", status, true, true);
  const foundryOn = systemKeepsFoundryStatuses();
  for (const status of foreignAtInit.values()) {
    const kept = SYSTEM_KEPT_STATUS_IDS.includes(status?.id);
    outside("foreign", status, kept || foundryOn, kept);
  }
  return known;
}

/**
 * Every id a new status cannot take: the known ones.
 *
 * @param {object} [setting]  the arrangement whose Judge-made statuses count as known
 * @returns {Set<string>}
 */
export function takenStatusIds(setting = storedPalette()) {
  return new Set(knownStatuses(setting).map((status) => status.id));
}

/**
 * The palette as stored: every known status with whether it is on the
 * palette, at which place, and whether it is registered.
 *
 * @returns {ReturnType<typeof resolvePalette>}
 */
export function readStatusPalette() {
  const stored = storedPalette();
  return resolvePalette(stored, knownStatuses(stored));
}

/**
 * A palette entry as `CONFIG.statusEffects` holds it: kept off the HUD when
 * off the palette, and carrying its place when the palette has an order. With
 * no place the HUD lists by name.
 */
function statusConfig(entry, arranged) {
  const { order: _order, ...data } = entry.data ?? {};
  const config = { ...data, id: entry.id, name: entry.name, img: entry.img };
  if (!entry.on) config.hud = false;
  else if (arranged) config.order = entry.order;
  return config;
}

/**
 * Write the palette to `CONFIG.statusEffects`: every registered status, the
 * ones on the palette carrying their place. Called again whenever the stored
 * arrangement changes.
 *
 * @returns {ReturnType<typeof resolvePalette>} the palette written
 */
export function applyStatusPalette() {
  const stored = storedPalette();
  const arranged = isArranged(stored);
  const palette = resolvePalette(stored, knownStatuses(stored));
  const registered = palette.filter((entry) => entry.registered);
  CONFIG.statusEffects.length = 0;
  CONFIG.statusEffects.push(...registered.map((entry) => statusConfig(entry, arranged)));
  written.clear();
  for (const entry of registered) written.add(entry.id);
  return palette;
}

/** The stored arrangement changed: rewrite the palette and redraw an open token HUD. */
export function onStatusPaletteChange() {
  applyStatusPalette();
  const hud = globalThis.canvas?.tokens?.hud;
  if (hud?.rendered) hud.render();
}

/**
 * Take the token palette: remember what the system, Foundry and earlier
 * packages offered, write the palette in the Judge's arrangement, and declare
 * the table the figures come from. At `init`, after the arrangement's setting
 * is registered and after the system's own `init` has written its list: a
 * token drawn before this runs offers the generic list. The system points
 * Foundry's blindness at the Blinded condition itself. The wrap of the Active
 * Effect class's `shouldApplyChange` is installed here too, once, since the
 * entries it serves are registered here.
 */
export function registerStatusEffects() {
  if (!paletteTaken) {
    paletteTaken = true;
    for (const status of [...CONFIG.statusEffects]) if (status?.id) foreignAtInit.set(status.id, status);
    // Emptied here so what was just remembered is not read back as arriving later.
    CONFIG.statusEffects.length = 0;
  }
  applyStatusPalette();
  wrapEffectFilter();
  expectTables(CONDITIONS_DOC, [CONDITIONS_TABLE]);
}

/* -------------------------------------------- */
/*  Stacks of one condition                      */
/* -------------------------------------------- */

/**
 * The actor's effect that carries status `id` in its own right (`ownStatuses`), or null, so a
 * stacks write never lands on an effect that carries it only beside a status implying it.
 * Spread first: an embedded collection is not an array.
 */
const effectCarrying = (actor, id) => [...(actor?.effects ?? [])].find((e) => e?.statuses && ownStatuses(e.statuses).includes(id)) ?? null;

/**
 * How many causes the actor's effect for condition `id` stands for: 0 when no
 * effect carries it, and 1 for an effect that records no count (a condition
 * toggled by hand), the same reading `subjectOf` gives it.
 */
export function conditionStacksOf(actor, id) {
  const effect = effectCarrying(actor, id);
  if (!effect) return 0;
  return Math.max(1, Math.floor(numOrNull(effect.flags?.[MODULE_ID]?.[STACKS_FLAG]) ?? 1));
}

/**
 * Put the actor's condition `id` at `n` stacks. At zero or below the status is
 * lifted; otherwise it is switched on when absent and its effect records the
 * count. The effect is found by the status it carries, so it is the one a
 * token's palette toggles.
 *
 * @returns {Promise<number>} the stacks the actor carries afterwards
 */
export async function setConditionStacks(actor, id, n) {
  if (!actor) return 0;
  const want = Math.max(0, Math.floor(Number(n) || 0));
  let effect = effectCarrying(actor, id);
  if (want <= 0) {
    if (effect) await actor.toggleStatusEffect(id, { active: false });
    return 0;
  }
  if (!effect) {
    await actor.toggleStatusEffect(id, { active: true });
    effect = effectCarrying(actor, id);
  }
  if (!effect) return 0;
  if (numOrNull(effect.flags?.[MODULE_ID]?.[STACKS_FLAG]) !== want) await effect.setFlag(MODULE_ID, STACKS_FLAG, want);
  return want;
}

/* -------------------------------------------- */
/*  Reading a roll's parties                     */
/* -------------------------------------------- */

/**
 * How an attack is made: the system's own kind (melee, missile, thrown) as
 * the throw was asked with, else what the weapon's two flags say.
 */
function attackKind(item, type) {
  if (type === "melee" || type === "missile" || type === "thrown") return type;
  const sys = item?.system ?? {};
  return sys.missile && !sys.melee ? "missile" : "melee";
}

/**
 * The conditions' reading of one attack, or null when neither side has any.
 * A target whose prepared Armor Class already holds what the system's
 * condition effects add to it (`acStepsCounted`: a character's, and another
 * type's once the system is seen to count it) has it counted by core's throw;
 * any other's does not, so each step its condition effects make to
 * `system.ac.mod` is a term here, sign reversed as the module's own Armor Class
 * rows are, and the steps the waiver spares join `waived` the same way. Each of
 * those carries its change's `type`, which the module's own terms do not.
 */
function attackConditions(actor, targetActor, item, type) {
  const attacker = subjectOf(actor);
  const target = subjectOf(targetActor);
  if (!attacker?.statuses?.size && !target?.statuses?.size) return null;
  const kind = attackKind(item, type);
  const math = attackMath({ attacker, target, kind, attackerSize: sizeRank(actor), targetSize: sizeRank(targetActor) });
  // A spell's own bar on casting is told by the cast, so a carrier's attack does not tell it again.
  if (isSpellCarrier(item)) math.forbidden = math.forbidden.filter((id) => !forbiddenBy(new Set([id]), "cast").length);
  if (!targetActor || acStepsCounted(targetActor)) return { kind, ...math };
  const read = conditionSteps(targetActor, CONDITION_STEP_KEYS.ac);
  return {
    kind,
    ...math,
    terms: [...math.terms, ...read.steps.map((step) => ({ condition: step.condition, value: -step.value, side: "target", type: step.type }))],
    waived: [...math.waived, ...read.waived.map((step) => ({ condition: step.condition, value: -step.value, type: step.type }))],
  };
}

/* -------------------------------------------- */
/*  Telling the table                            */
/* -------------------------------------------- */

/**
 * A condition's name as a term carries it: the target's are marked as the
 * target's, and a term built from a step ends with the change's type where it
 * is not `add` or `subtract` (`kindedLabel`). A term with no `type` reads bare.
 */
const termLabel = (part) =>
  kindedLabel(part.side === "target" ? loc("term.target", { name: nameOf(part.condition) }) : nameOf(part.condition), part.type);

const list = (ids) => [...new Set(ids)].map(nameOf).join(", ");
const partList = (parts) => parts.map((p) => `${termLabel(p)} ${signed(p.value)}`).join(", ");

/** The figures an opposing carrier imposes on a roll, each named by its source and its page. */
const importedList = (parts) =>
  parts.map((p) => loc(p.cite ? "term.imposedCited" : "term.imposed", { source: p.source, cite: p.cite, value: signed(p.value) })).join(", ");

/** Say which figures a roll could not place, each with the circumstance it waits on. */
function reportPending(name, pending) {
  if (!pending.length) return;
  const rows = pending.map((p) => `${nameOf(p.condition)} ${signed(p.value)} (${loc(`when.${p.when}`)})`).join(", ");
  ui.notifications?.info(loc("notice.pending", { name, rows }));
}

/** Say what a shifted roll took, where the roll's own card cannot. */
function reportApplied(name, roll, parts) {
  if (!parts.length) return;
  ui.notifications?.info(loc("notice.applied", { name, roll: loc(`roll.${roll}`), rows: partList(parts) }));
}

/* -------------------------------------------- */
/*  The attack throw                             */
/* -------------------------------------------- */

/** The label core gives a kind of attack. */
const kindName = (kind) => game.i18n.localize(`ACKS.throw.attackType.${kind}`);

/**
 * The kinds of attack this attack's conditions rule out, `kind → condition
 * ids`, among every kind of attack and whatever the weapon offers: empty for a
 * Judge's attack and for a read that is no attack (`refuses` sets them, and only
 * a Player's attack with conditions has them). They depend on the attacker alone,
 * so a retarget keeps them. `offeredOnly` keeps the kinds the weapon's own,
 * unfiltered offer (`ctx.offeredKinds`) lists, which is what a note says.
 *
 * @param {object} ctx  the attack's context
 * @param {{offeredOnly?: boolean}} [how]
 * @returns {Map<string, string[]>}
 */
export function barredKindsOf(ctx, { offeredOnly = false } = {}) {
  const held = ctx?.barredKinds instanceof Map ? ctx.barredKinds : new Map();
  if (!offeredOnly) return held;
  const offered = Array.isArray(ctx?.offeredKinds) ? ctx.offeredKinds : [];
  return new Map([...held].filter(([kind]) => offered.includes(kind)));
}

/**
 * What an actor's conditions say of one kind of attack, for the seat that
 * would make it: the conditions that rule it out and the verdict the seat
 * gets. A Player is blocked (`block`), a Judge warned (`warn`), and `null`
 * where nothing rules the kind out. The one reader of that policy, for a
 * feature that makes an attack of its own.
 *
 * @param {Actor} actor  the attacker
 * @param {{kind?: string, isGM?: boolean}} [how]  the kind of attack (melee by default) and whether the seat is a Judge's
 * @returns {{conditions: string[], severity: "block"|"warn"|null}}
 */
export function attackBarVerdict(actor, { kind = "melee", isGM = false } = {}) {
  const statuses = subjectOf(actor)?.statuses;
  const conditions = attackBars(statuses, { offered: [kind], requested: kind }).barred[kind] ?? [];
  return { conditions, severity: conditions.length ? (isGM ? "warn" : "block") : null };
}

/** Set while a weapon's offer is read for `refuses`, so that `attackTypesLast` leaves the offer whole. */
let readingOffer = false;

/** The kinds a weapon offers, unfiltered by any attack in flight, or every kind of attack where it offers none (as the system's dialog reads it). */
function offeredKinds(weapon) {
  let own;
  readingOffer = true;
  try {
    own = weapon?.system?.getAttackTypes?.();
  } finally {
    readingOffer = false;
  }
  return Array.isArray(own) && own.length ? [...own] : [...ATTACK_KINDS];
}

/**
 * The conditions' reading of the attack in flight, for one kind of attack.
 * Read once per attack and kind — the dialog's preview asks again on every
 * keystroke — and told to the table the first time: the rows that
 * wait on a circumstance, and what the system's throw has no place for (a
 * scaled damage roll, a waived throw), which is applied by hand. The bars it
 * finds are told on the attack's card (`cardBars`), not as a notice.
 */
function conditionsOf(ctx, attackType) {
  ctx.conditions ??= {};
  if (attackType in ctx.conditions) return ctx.conditions[attackType];
  let math = null;
  try {
    math = attackConditions(ctx.actor, ctx.targetActor, ctx.item, attackType);
  } catch (error) {
    console.error(`${MODULE_ID} | conditions could not read an attack; it rolls without them`, error);
  }
  ctx.conditions[attackType] = math;
  if (math && !ctx.conditionsTold) {
    ctx.conditionsTold = true;
    reportPending(ctx.actor.name, math.pending);
    const unplaced = [...math.damageFactorBy, ...(math.autoHit ? [math.autoHit] : [])];
    if (unplaced.length) notifyGuidance("warn", loc("notice.unplaced", { name: ctx.actor.name, conditions: list(unplaced) }));
  }
  return math;
}

/**
 * The attack seam's contributor: each figure is a labelled modifier on the
 * attacker's throw (the target's rows marked as the target's) or on the
 * damage roll. A Player's attack its conditions rule out is refused before
 * anything is asked or rolled, and a kind they rule out is not offered; a
 * Judge's is made, with the bar told on the card. A spell's carrier is never
 * refused here (the cast judges its own bars), and its card tells what rules
 * its delivery out, on any seat.
 */
const conditionContributor = {
  // A spell's carrier is asked for its attack throw only; its damage is the spell's own.
  carriers: ["attack"],
  refuses(ctx) {
    if (game.user?.isGM || isSpellCarrier(ctx.item)) return false;
    const statuses = subjectOf(ctx.actor)?.statuses;
    if (!statuses?.size) return false;
    const offered = offeredKinds(ctx.weapon);
    const bars = attackBars(statuses, { offered, requested: ctx.type });
    if (bars.refused) {
      const named = bars.kind && bars.barred[bars.kind];
      const onOffer = Object.keys(bars.barred).filter((kind) => offered.includes(kind));
      notifyGuidance("warn",
        named
          ? loc("notice.attackRefusedKind", { name: ctx.actor.name, kind: kindName(bars.kind), conditions: list(named) })
          : ctx.weapon
            ? loc("notice.attackRefusedOffer", { name: ctx.actor.name, kinds: onOffer.map(kindName).join(", "), conditions: list(onOffer.flatMap((kind) => bars.barred[kind])) })
            : loc("notice.attackRefused", { name: ctx.actor.name, conditions: list(Object.values(bars.barred).flat()) }),
      );
      return true;
    }
    ctx.offeredKinds = offered;
    ctx.barredKinds = new Map(Object.entries(attackBars(statuses, { offered: ATTACK_KINDS }).barred));
    return false;
  },
  // A kind the attack's conditions rule out is not offered while that weapon's attack is made (`refuses` has seen to it that one is left).
  // Removal only, asked after every `attackTypes` answer: a contributor that adds a kind (the equipment feature's thrown) cannot bring one back,
  // and the two answers give the same list in either order.
  attackTypesLast(item, types) {
    if (readingOffer) return types;
    const ctx = attackInFlight(item?.parent);
    if (!ctx || ctx.item !== item) return types;
    const barred = barredKindsOf(ctx);
    if (!barred.size) return types;
    return types.filter((kind) => !barred.has(kind));
  },
  // The bars the card tells, for `kind`, the kind the throw was made with (the seam reads it off the card). A bar on the attacker is
  // stamped on every seat's card with whether a Judge's seat made it: a Player's attack that carries one is a spell's carrier, which is
  // never refused, and its card says what rules the delivery out. A spell's own bar on casting is the cast's.
  cardBars(ctx, kind, lines) {
    const math = kind ? ctx.conditions?.[kind] : null;
    if (!math) return lines;
    const mine = [];
    const forbidden = [...new Set(math.forbidden)];
    const shielded = [...new Set(math.shielded)];
    if (forbidden.length) mine.push({ key: "forbidden", conditions: forbidden, kind, judge: game.user?.isGM === true });
    if (shielded.length) mine.push({ key: "shielded", conditions: shielded, target: String(ctx.targetName ?? "") });
    return [...lines, ...mine];
  },
  attack(ctx, attackType, modifiers) {
    const math = conditionsOf(ctx, attackType);
    if (!math) return modifiers;
    // The direction is the dialog's live choice, so it is settled on every ask and never cached with the reading.
    const settled = settleDirection(math.terms, ctx.directionPick?.());
    if (settled.unread) console.warn(`${MODULE_ID} | the direction's figure is not in the attack dialog; the target's vulnerable figure is left out rather than stacked`);
    const rows = settled.terms.map((part) => ({ label: termLabel(part), value: part.value }));
    if (settled.offset) rows.push({ label: loc("term.directionOffset", { name: nameOf("vulnerable") }), value: -settled.offset });
    return [...modifiers, ...rows];
  },
  damage(ctx, attackType, modifiers) {
    const math = conditionsOf(ctx, attackType);
    if (!math) return modifiers;
    return [...modifiers, ...math.damage.map((part) => ({ label: nameOf(part.condition), value: part.value }))];
  },
};

/**
 * Hold `delta` on `cell[key]` while `run` reads it, then put the field back. Core's `rollSave` takes no
 * modifier and reads the figure it rolls against before it awaits anything, so a held shift reaches
 * its own roll and card.
 */
export function withShift(cell, key, delta, run) {
  const was = cell?.[key];
  if (!delta || numOrNull(was) == null) return run();
  cell[key] = Number(was) + delta;
  try {
    return run();
  } finally {
    cell[key] = was;
  }
}

/* -------------------------------------------- */
/*  The rolls core makes from stored fields      */
/* -------------------------------------------- */

/**
 * One of the creature's own rolls, read and reported; null when nothing
 * applies. `options.save` names the saving throw, for the rows that reach
 * only some.
 */
function ownRoll(actor, on, options = {}) {
  const subject = subjectOf(actor);
  if (!subject?.statuses?.size) return null;
  const math = rollMath(on, subject, undefined, options);
  reportPending(actor.name, math.pending);
  reportApplied(actor.name, on, math.parts);
  if (math.exempt.length) {
    notifyGuidance("warn", loc("notice.exempt", { name: actor.name, conditions: list(math.exempt) }));
  }
  return math;
}

/**
 * The figure a roll's records (`roll-mods.mjs`) take off a saving throw's
 * number: the saver's save parts that hold for this throw (`save`, the system's
 * key). A scoped part depends on what is resisted, which this roll does not
 * name, so it is told and left out.
 */
function recordSaveShift(actor, save) {
  try {
    const mods = sheetSaveShift(actor, { save });
    tellRollMods(mods.told);
    return mods.total;
  } catch (error) {
    console.error(`${MODULE_ID} | a record's saving-throw figure could not be read; the throw rolls without it`, error);
    return 0;
  }
}

/**
 * The figure the system's condition effects put on a non-character's saving
 * throw: core's roll adds `system.save.mod` for a character only, so a
 * monster's steps (`conditionSteps`) are this module's to add, and the notice
 * names each by its effect (`stepLabel`), since core's card shows one bare
 * number. Zero for a character, whose roll already carries them. While the
 * system rolls, `onRollSave` holds the same total off the monster's
 * `save.mod`, so a system that adds that field to a monster's roll counts its
 * stored part and not these steps a second time.
 */
function monsterSaveSteps(actor) {
  if (!actor || actor.type === ACTOR_TYPE.character) return 0;
  try {
    const { steps } = conditionSteps(actor, CONDITION_STEP_KEYS.save);
    const total = sumSteps(steps);
    if (steps.length) {
      const rows = steps.map((step) => `${stepLabel(step.effect, step.condition, step.type)} ${signed(step.value)}`).join(", ");
      globalThis.ui?.notifications?.info(loc("notice.applied", { name: actor.name, roll: loc("roll.save"), rows }));
    }
    return total;
  } catch (error) {
    console.error(`${MODULE_ID} | a condition's saving-throw step could not be read; the throw rolls without it`, error);
    return 0;
  }
}

/**
 * A saving throw: a bonus lowers the number to roll. `save` is the system's
 * key for the throw, which is not always the conditions' name for it. The
 * natural die judges it as it does every throw (`withNaturalDie`), each saver
 * being proficient in a save. A failed one takes away the states it costs. This wrapper is the method's one owner: the conditions'
 * figure and the records' figure are read here and nowhere else.
 */
function onRollSave(wrapped, save, ...rest) {
  let math = null;
  try {
    math = ownRoll(this, "save", { save: saveKindOf(save) });
  } catch (error) {
    console.error(`${MODULE_ID} | conditions could not read a saving throw; it rolls without them`, error);
  }
  const cell = this.system?.saves?.[save];
  const steps = monsterSaveSteps(this);
  const shift = -((math?.total ?? 0) + recordSaveShift(this, save) + steps);
  const target = numOrNull(cell?.value) == null ? null : Number(cell.value) + shift;
  const title = game.i18n.format("ACKS.roll.save", { save: game.i18n.localize(`ACKS.saves.${save}.long`) });
  const roll = () => withNaturalDie(this, { title, proficient: true }, () => wrapped(save, ...rest));
  const rolled = withShift(this.system?.save, "mod", -steps, () => withShift(cell, "value", shift, () => withLegacyRollModes(roll)));
  if (target != null && lostTo(this.statuses, "save").length) void loseOnFailedSave(this, rolled, target);
  return rolled;
}

/**
 * Run an adventuring throw with the creature's conditions on it: a bonus
 * lowers the number to roll, held on the stored target for as long as `run`
 * reads it. Called by the adventuring throw's one wrapper
 * (`patches/adventuring-roll.mjs`), which owns that method.
 *
 * A stated `target` is the figure the throw is made against in place of the
 * stored one, BEFORE conditions: the conditions are applied to it here, once,
 * and the stored field is put back after.
 *
 * @param {Actor} actor   the creature rolling
 * @param {string} advKey the `system.adventuring` key thrown against
 * @param {() => *} run   the roll; it reads the target before it awaits anything
 * @param {object} [opts]
 * @param {number} [opts.target] the pre-condition figure to throw against
 */
export function withAdventuringConditions(actor, advKey, run, { target } = {}) {
  let math = null;
  try {
    math = ownRoll(actor, "throw");
  } catch (error) {
    console.error(`${MODULE_ID} | conditions could not read an adventuring throw; it rolls without them`, error);
  }
  const cell = actor?.system?.adventuring;
  const shift = -(math?.total ?? 0);
  if (numOrNull(target) == null || !cell) return withShift(cell, advKey, shift, run);
  const was = cell[advKey];
  cell[advKey] = Number(target) + shift;
  try {
    return run();
  } finally {
    cell[advKey] = was;
  }
}

/**
 * Run the system's morale roll with the creature's conditions on it: the
 * figure joins the morale score the roll adds, for as long as `run` reads it.
 * Called by the morale roll's one wrapper (`patches/morale-roll.mjs`), which
 * owns that method.
 *
 * @param {Actor} actor  the creature rolling
 * @param {() => *} run  the system's roll
 */
export function withMoraleConditions(actor, run) {
  let math = null;
  try {
    math = ownRoll(actor, "morale");
  } catch (error) {
    console.error(`${MODULE_ID} | conditions could not read a morale roll; it rolls without them`, error);
  }
  return withShift(actor?.system?.details, "morale", (math?.total ?? 0) + recordMoraleShift(actor), run);
}

/**
 * The figure the creature's records (`roll-mods.mjs` `moraleShift`) add to a
 * morale roll, told to the table. Read whether or not the creature holds a
 * condition, since a record's part needs no status; zero where nothing applies
 * or a record cannot be read.
 */
function recordMoraleShift(actor) {
  try {
    const shift = moraleShift(actor);
    tellRollMods(shift.told);
    return shift.total;
  } catch (error) {
    console.error(`${MODULE_ID} | a record's morale figure could not be read; the roll goes without it`, error);
    return 0;
  }
}

/**
 * A character's speeds after core computes them from its load: every speed
 * keeps the share its conditions leave it.
 */
function onCalculateMovement(wrapped, ...args) {
  const result = wrapped(...args);
  try {
    const subject = subjectOf(this);
    if (!subject?.statuses?.size) return result;
    const { factor } = speedMath(subject);
    if (factor >= 1) return result;
    const keep = (v) => Math.floor(Number(v) * factor * 10) / 10;
    const speeds = this.system.movementacks;
    for (const key of ["exploration", "combat", "chargerun", "expedition"]) {
      if (numOrNull(speeds?.[key]) != null) speeds[key] = keep(speeds[key]);
    }
    if (numOrNull(this.system.movement?.base) != null) this.system.movement.base = keep(this.system.movement.base);
  } catch (error) {
    console.error(`${MODULE_ID} | conditions could not read a speed; core's value stands`, error);
  }
  return result;
}

/**
 * Hold every combatant's surprise figure on the field the Surprise Matrix
 * reads, for as long as `run` takes: its own conditions' figure, and what the
 * opposing side's rows change of the figure core reads for it
 * (`surprise-parts.mjs`), each named by its source and page. A combatant whose actor re-prepared in that time has a
 * fresh field, which is left alone. Which side rolls is the matrix's to decide
 * and is not visible from here, so the figures are told once, as what is held,
 * for whoever does roll.
 *
 * @param {object} pools the matrix's combatant pools, by disposition
 * @param {() => Promise<*>} run core's roll
 */
export async function withSurpriseConditions(pools, run) {
  const held = [];
  try {
    const against = surpriseAgainst(pools);
    for (const [pool, combatants] of Object.entries(pools ?? {})) {
      const imposed = against.imposedOn[sideOfPool(pool)] ?? [];
      for (const combatant of combatants ?? []) {
        const actor = combatant?.actor;
        const cell = actor?.system?.surprise;
        if (!cell || numOrNull(cell.avoidsurprise) == null) continue;
        const subject = subjectOf(actor);
        const own = subject?.statuses?.size ? rollMath("surprise", subject) : null;
        if (own) reportPending(actor.name, own.pending);
        const shift = (own?.total ?? 0) + sumOfParts(imposed);
        if (!shift) continue;
        held.push({ actor, cell, was: cell.avoidsurprise, parts: own?.parts ?? [], imposed });
        cell.avoidsurprise = Number(cell.avoidsurprise) + shift;
      }
    }
    if (held.length) {
      const rows = held.map((h) => [`${h.actor.name}: `, [partList(h.parts), importedList(h.imposed)].filter(Boolean).join(", ")].join("")).join("; ");
      ui.notifications?.info(loc("notice.surprise", { rows }));
    }
    for (const { parts, by, value } of against.lifted) {
      const rows = parts.map((p) => `${p.bearer}: ${importedList([p])}`).join("; ");
      ui.notifications.info(loc("notice.surpriseLifted", { rows, name: by, value: value ? signed(value) : "0" }));
    }
    if (against.left.length) {
      const rows = against.left.map((n) => `${n.bearer}: ${n.source}`).join(", ");
      ui.notifications?.info(loc("notice.surpriseLeft", { rows }));
    }
  } catch (error) {
    console.error(`${MODULE_ID} | conditions could not read a surprise roll; it rolls without them`, error);
  }
  try {
    return await run();
  } finally {
    for (const { actor, cell, was } of held) if (actor.system?.surprise === cell) cell.avoidsurprise = was;
  }
}

/* -------------------------------------------- */
/*  The tracker lifting what it ends             */
/* -------------------------------------------- */

/**
 * The ids of the effects on `actor` that hold status `id` and no status but the
 * ones its entry brings: the effects a hand, a cast or an older entry made that
 * Foundry's lookup by the entry's static `_id` does not reach.
 */
function holdingOnly(actor, id) {
  const brought = new Set([id, ...impliedStatuses(id)]);
  return [...(actor.effects ?? [])].filter((e) => e?.statuses?.has?.(id) && [...e.statuses].every((status) => brought.has(status))).map((e) => e.id);
}

/**
 * Take the statuses `ids` off an actor, one at a time, through the system's own
 * toggle. Foundry looks an entry with a static id up by that id alone, so an
 * effect that holds the status under another id, by itself or with only the
 * statuses its entry brings (one a hand made, one a cast wrote, or one made
 * before the entry had its id), is deleted after the toggle. An effect that
 * holds any other status beside it stays, and so does the effect of a state
 * when the status lifted is one that state brings. A status that cannot be
 * lifted is logged and the rest still are.
 */
export async function lift(actor, ids) {
  for (const id of ids) {
    const key = `${actor.uuid}|${id}`;
    LIFTING.set(key, (LIFTING.get(key) ?? 0) + 1);
    try {
      await actor.toggleStatusEffect(id, { active: false });
      const alone = holdingOnly(actor, id);
      if (alone.length) await actor.deleteEmbeddedDocuments("ActiveEffect", alone);
    } catch (error) {
      console.error(`${MODULE_ID} | could not lift ${id} from ${actor.name}`, error);
    } finally {
      const left = (LIFTING.get(key) ?? 1) - 1;
      if (left > 0) LIFTING.set(key, left);
      else LIFTING.delete(key);
    }
  }
}

/** The lifts in flight on this client, counted by `${actor uuid}|${status id}` while `lift` is taking that status off. */
const LIFTING = new Map();

/**
 * Whether `lift` is taking status `id` off `actor` on this client right now: the
 * tracker's turn lift, a loss's lift and a fight's end all pass through it, so
 * a delete hook that sees it set knows no hand removed the effect.
 */
export const liftInFlight = (actor, id) => LIFTING.has(`${actor?.uuid}|${id}`);

/**
 * For each state on `actor` that another combatant of `combat` gave it, that
 * giver's combatant id.
 */
function giversIn(actor, combat) {
  const givers = {};
  for (const effect of actor.effects ?? []) {
    if (effect?.disabled) continue;
    for (const status of effect.statuses ?? []) {
      if (!CONDITIONS[status]?.given) continue;
      const giver = giverOf(effect, actor);
      if (giver && combat.combatants.get(giver.id) === giver) givers[status] = giver.id;
    }
  }
  return givers;
}

/** Whether no effect putting `status` on `actor` was made in round `round` of a fight or later. */
function carriedInto(actor, status, round) {
  return [...(actor.effects ?? [])].every((e) => e?.disabled || !e.statuses?.has(status) || !(e.start?.round >= round));
}

/**
 * As a combatant's turn begins, take off every combatant what ends there: its
 * own states that end with a turn, and the states it gave the others. With
 * `before`, only what was carried into that round: the turn is already over,
 * and what was taken up during it stands.
 */
async function liftAtTurn(combat, acting, { before = null } = {}) {
  if (!acting) return;
  const seen = new Set();
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor) continue;
    const ending = endingAtTurn(actor.statuses, { self: combatant.id, acting, givers: giversIn(actor, combat) });
    const ids = before == null ? ending : ending.filter((id) => carriedInto(actor, id, before));
    // One actor behind two combatants is lifted once.
    await lift(actor, ids.filter((id) => !seen.has(`${actor.uuid}:${id}`)));
    for (const id of ids) seen.add(`${actor.uuid}:${id}`);
  }
}

/**
 * Per fight, the round that opened before its initiative was rolled and has
 * not begun. The system clears initiative as a round opens, and until it is
 * rolled the tracker's current combatant is not acting: the tracker only
 * follows the roll. Held by the lifting client; a reload in that window
 * forgets it.
 */
const unrolled = new Map();

/** Whether any combatant of `combat` is still without an initiative. */
const awaitsRoll = (combat) => combat.combatants.some((c) => c.initiative == null);

/** Run a turn hook's call; a listener that throws costs only itself. */
function tellListeners(call) {
  try {
    call();
  } catch (error) {
    console.error(`${MODULE_ID} | a turn listener failed`, error);
  }
}

/**
 * Apply a turn event (`began` or `ended`, for `combatantId`) to every record of
 * `combat` carrying a `turnLife` flag, on the actor of any combatant of it: a
 * record whose count is reached is deleted by id, and any other that counted
 * the turn has its `seen` written, once. A fight's records are its own: a
 * record of another fight is never touched. A record in a fight that is
 * deleted stays, and the flag clock ends it. A record carrying a turn mark
 * (written outside a fight) is deleted as its own combatant's turn begins.
 */
async function liftTurnLife(combat, combatantId, kind) {
  const event = { kind, combatId: combat.id, combatantId };
  const done = new Set();
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor) continue;
    // One actor behind two combatants holds each record once.
    for (const effect of [...(actor.effects ?? [])]) {
      const record = readTurnLife(effect?.flags?.[MODULE_ID]?.[FLAG_TURN_LIFE]);
      const key = effect?.uuid ?? effect;
      if (!record && markLifts(effect?.flags?.[MODULE_ID]?.[FLAG_TURN_MARK], event, combatant.id === combatantId) && !done.has(key)) {
        done.add(key);
        try {
          await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
        } catch (error) {
          console.error(`${MODULE_ID} | could not lift a record marked for ${actor.name}'s first turn`, error);
        }
        continue;
      }
      if (!record || done.has(key)) continue;
      done.add(key);
      const step = turnLifeStep(record, event);
      try {
        if (step.lift) await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
        else if (step.seen !== record.seen) await effect.setFlag(MODULE_ID, FLAG_TURN_LIFE, { ...record, seen: step.seen });
      } catch (error) {
        console.error(`${MODULE_ID} | could not step a record's turn count on ${actor.name}`, error);
      }
    }
  }
}

/**
 * A turn begins: the records that end as it starts go first, then what ends
 * with the turn, then the hook, which carries `{round}`, the round the turn
 * began in. With `counts` false the tracker is on a turn that already began
 * (the Judge stepped back, or the order moved under it), which lifts what the
 * turn lifts and is no new turn for a record or a listener.
 */
async function beginTurn(combat, combatantId, { before = null, counts = true, round = combat.round } = {}) {
  if (!combatantId) return;
  if (counts) await liftTurnLife(combat, combatantId, "began");
  await liftAtTurn(combat, combatantId, before == null ? {} : { before });
  if (counts) tellListeners(() => Hooks.callAll(TURN_BEGAN_HOOK, combat, combatantId, { round }));
}

/**
 * A turn ends: the records that end with it, then the hook, which carries
 * `{round, path}`: the round it began in, whichever round the tracker has
 * moved on to, and the token's movement, copied before any wait because
 * Foundry clears it as the turn passes.
 */
async function endTurn(combat, combatantId, round = combat.round) {
  if (!combatantId) return;
  const path = pathOf({ combat, combatantId, round });
  await liftTurnLife(combat, combatantId, "ended");
  tellListeners(() => Hooks.callAll(TURN_ENDED_HOOK, combat, combatantId, { round, path }));
}

/**
 * The tracker changed who is current. A round that opened unrolled begins when
 * every combatant has rolled, or when the Judge moves the tracker on without
 * that; in between, a change of the current combatant is the roll re-sorting
 * the order and no turn. The turn the tracker leaves ends before the next one
 * begins, and a round that opens unrolled still ends the turn it was
 * advanced from; a turn the Judge passed over by hand begins and ends as it
 * is passed. A round that opens with no combatant current (the system's
 * `nextRound` at round 0) is marked unrolled as well, and the step that then
 * puts a combatant on the tracker begins that turn and ends none.
 */
async function onTurnChange(combat, prior, current) {
  if (!current) return;
  const now = combat.combatants.get(current.combatantId);
  const opening = prior?.round !== current.round;
  // Read before an opening overwrites it: leaving a round that never began ends no turn.
  const edges = turnEdges(prior, current, { unrolled: unrolled.get(combat.id) ?? null });
  if (!now) {
    // A round opened with no one on the tracker is unrolled all the same: the step that puts a combatant on it begins that turn.
    if (opening) {
      unrolled.set(combat.id, current.round);
      await endTurn(combat, edges.ended, prior?.round);
    }
    return;
  }
  if (opening && now.initiative == null) {
    unrolled.set(combat.id, current.round);
    await endTurn(combat, edges.ended, prior?.round);
    return;
  }
  let { ended, began } = edges;
  let passed = null;
  if (!opening && unrolled.get(combat.id) === current.round) {
    // A step off an empty tracker is forward, whatever number it lands on.
    const advanced = current.turn > prior.turn || !prior.combatantId;
    if (!advanced && awaitsRoll(combat)) return;
    if (advanced) passed = prior.combatantId;
    // The round's first turn begins here, forward or back; the position the tracker held was no turn.
    began = true;
    ended = null;
  }
  unrolled.delete(combat.id);
  // Moved on by hand: the turn the tracker left has passed.
  if (passed) {
    await beginTurn(combat, passed, { before: current.round, round: current.round });
    await endTurn(combat, passed, current.round);
  }
  await endTurn(combat, ended, prior?.round);
  await beginTurn(combat, now.id, { counts: began, round: current.round });
}

/**
 * An initiative was rolled in a round that opened unrolled. When the last one
 * lands with the tracker already on the round's first combatant, no turn
 * change follows, and that turn begins here.
 */
function onInitiativeRolled(combat) {
  if (!unrolled.has(combat?.id)) return;
  // The tracker re-sorts after the combatants' own update hooks.
  setTimeout(() => {
    if (unrolled.get(combat.id) !== combat.round || combat.turn !== 0 || awaitsRoll(combat)) return;
    unrolled.delete(combat.id);
    void beginTurn(combat, combat.combatant?.id);
  }, 0);
}

/* -------------------------------------------- */
/*  States lost before they end                  */
/* -------------------------------------------- */

/** The operation key under which a pre-update tells the update that hit points fell, with the figures either side. */
const HP_FELL = "hpFell";

/** The loss in flight, by the losing actor's uuid: `{cause, ids}` for as long as `loseStates` is lifting. */
const LOSING = new Map();

/**
 * The loss `loseStates` is lifting for this actor right now, `{cause, ids}`, or
 * null. A delete hook fired by that lift runs on this client while the loss is
 * held, so it can name what cost the state; once `loseStates` has finished (or
 * thrown) there is nothing to read. `STATES_LOST_HOOK` fires after the lift and
 * cannot serve.
 */
export const lossInFlight = (actor) => LOSING.get(actor?.uuid) ?? null;

/**
 * Take off an actor the states `cause` costs it, say so, and fire
 * `STATES_LOST_HOOK` with `(actor, ids, cause)` when anything was lost. Run by
 * the client that made the change, which is one client and holds the rights
 * the change itself needed. `cause` is a `lostTo` cause.
 *
 * @returns {Promise<string[]>} the status ids taken off
 */
export async function loseStates(actor, /** @type {"damage" | "save" | "moved" | "attacked"} */ cause) {
  const ids = lostTo(actor?.statuses, cause);
  if (!ids.length) return [];
  // The delete hooks `lift` fires on this client read the cause while it runs.
  const mine = { cause, ids };
  LOSING.set(actor.uuid, mine);
  try {
    await lift(actor, ids);
  } finally {
    if (LOSING.get(actor.uuid) === mine) LOSING.delete(actor.uuid);
  }
  ui.notifications?.info(loc("notice.lost", { name: actor.name, conditions: list(ids), cause: loc(`lost.${cause}`) }));
  try {
    Hooks.callAll(STATES_LOST_HOOK, actor, ids, cause);
  } catch (error) {
    console.error(`${MODULE_ID} | a states-lost listener failed`, error);
  }
  return ids;
}

/**
 * Delete, by id, the actor's records that end on `cause` (one of
 * `ENDS_ON_CAUSES`, the words of a record's `endsOn` flag) and say so. The ids are read from the
 * actor as it stands when this runs, so a record an earlier loss already took
 * is not asked for twice; a delete that fails is logged and ends nothing. Run
 * by the client that made the change, as `loseStates` is.
 *
 * @param {Actor} actor
 * @param {string} cause
 * @returns {Promise<string[]>} the ids deleted
 */
export async function loseRecords(actor, cause) {
  const effects = [...(actor?.effects ?? [])];
  const ids = endedBy(effects, cause);
  if (!ids.length) return [];
  const names = effects.filter((e) => ids.includes(e.id)).map((e) => e.name).filter(Boolean);
  try {
    await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  } catch (error) {
    console.error(`${MODULE_ID} | could not end ${actor.name}'s records on ${cause}`, error);
    return [];
  }
  ui.notifications?.info(loc("notice.recordsLost", { name: actor.name, records: names.join(", "), cause: loc(`lost.${cause}`) }));
  return ids;
}

/** After a saving throw resolves: one that came up under its number costs what a failed save costs. */
async function loseOnFailedSave(actor, rolled, target) {
  try {
    if (readSave(await rolled, target).success !== false) return;
    await loseRecords(actor, "save");
    await loseStates(actor, "save");
  } catch (error) {
    console.error(`${MODULE_ID} | could not read a saving throw's result for ${actor?.name}`, error);
  }
}

/** The listeners `onHpFall` holds, each `{handler, where}`. */
const HP_FALL_LISTENERS = [];

/** Whether the hit-point hooks that feed `HP_FALL_LISTENERS` are on yet. */
let hpFallHooked = false;

/**
 * Before an actor's update: mark the operation when it lowers the hit points.
 * The earlier value exists only here, on the client making the change; the
 * mark travels with the operation to every client.
 */
function notePriorHp(actor, changed, options) {
  const next = numOrNull(changed?.system?.hp?.value ?? changed?.["system.hp.value"]);
  const prior = numOrNull(actor?.system?.hp?.value);
  if (next == null || prior == null || next >= prior) return;
  options[MODULE_ID] = { ...options[MODULE_ID], [HP_FELL]: { prior, next } };
}

/**
 * Mark a creature as hurt by damage its temporary hit points took whole: the
 * same update hook a fall runs, with the hit points as they stand, so what
 * damage ends still ends.
 * @param {Actor.Implementation} actor
 * @param {number} value  its hit points
 * @param {number} taken  what the temporary ones took
 * @returns {Promise<void>}
 */
export async function markHurt(actor, value, taken) {
  if (value <= 0 || taken <= 0) return;
  const operation = { diff: false, [MODULE_ID]: { [HP_FELL]: { prior: value + taken, next: value } } };
  // @ts-expect-error -- fvtt-types has no dotted-path key and no module key on an operation; core carries both
  await actor.update({ "system.hp.value": value }, operation);
}

/** After a marked update, on every client: each listener whose `where` admits the fall is handed it. */
function runHpFall(actor, _changed, options, userId) {
  const fell = options?.[MODULE_ID]?.[HP_FELL];
  if (!fell) return;
  const fall = { prior: fell.prior, next: fell.next, userId };
  for (const { handler, where } of HP_FALL_LISTENERS) {
    try {
      if (where(actor, fall)) handler(actor, fall);
    } catch (error) {
      console.error(`${MODULE_ID} | a hit-point listener failed for ${actor?.name}`, error);
    }
  }
}

/**
 * Listen for a creature's hit points falling: the one pre-update mark and the
 * one update hook every feature shares, a token actor's delta included. The
 * handler runs on every client after the update, so the listener says which
 * client acts through `where`: it is given the actor and `{prior, next,
 * userId}` (the earlier and later hit points, and the user who made the change)
 * and answers whether `handler(actor, {prior, next, userId})` runs. A client
 * making the change tests `userId === game.user.id`; a prompt said once for the
 * table tests `isPrimaryGM()`. May be called before or after the status hooks
 * are installed.
 *
 * @param {Function} handler
 * @param {{where?: Function}} [o]
 */
export function onHpFall(handler, { where = () => true } = {}) {
  HP_FALL_LISTENERS.push({ handler, where });
  if (hpFallHooked) return;
  hpFallHooked = true;
  Hooks.on("preUpdateActor", notePriorHp);
  // A token actor's update runs preUpdateActor; a write to its ActorDelta document runs the delta's.
  Hooks.on("preUpdateActorDelta", (delta, changed, options) => notePriorHp(delta?.syntheticActor, changed, options));
  Hooks.on("updateActor", runHpFall);
}

/**
 * What damage costs a creature: its records that end on damage first, then the
 * states it loses to damage. In order, because a record may carry a state and
 * the second reads what is left.
 */
async function loseToDamage(actor) {
  try {
    await loseRecords(actor, "damage");
    await loseStates(actor, "damage");
  } catch (error) {
    console.error(`${MODULE_ID} | could not take away what damage costs ${actor?.name}`, error);
  }
}

/** What `deed-states.mjs` lifts and finds states with. */
const DEED_TRACKER = { lose: loseStates, holding: holdingOnly };

/** Listen for what takes a state away early: damage, an attack made, and a token moved out of its turn. */
function registerLosses() {
  // The client that made the change takes away what damage costs, and only a creature with something to lose.
  onHpFall((actor) => void loseToDamage(actor), {
    where: (actor, { userId }) => userId === game.user?.id && (lostTo(actor.statuses, "damage").length > 0 || endedBy(actor.effects, "damage").length > 0),
  });
  // The hook fires on the attacker's own client, after the attack has resolved, so the attacker's
  // records are its own to end; a spell carrier's attack counts like any other.
  Hooks.on(POST_ATTACK_HOOK, (actor) => void loseRecords(actor, "attack"));
  registerDeeds(DEED_TRACKER);
  // A token that moves while another combatant acts was moved, or spent what it held.
  // Before a round's initiative is rolled nobody acts, and a move there costs nothing.
  Hooks.on("moveToken", (token, movement, _operation, user) => {
    if (!user?.isSelf || movement?.method === "undo") return;
    const fight = token?.actor ? fightOf(token) : null;
    if (!fight) return;
    const acting = fight.combat.combatant;
    if (acting?.initiative == null) return;
    const own = fight.combatant;
    void (acting === own ? spendStates(token.actor, token, "moved", DEED_TRACKER) : loseStates(token.actor, "moved"));
  });
}

/* -------------------------------------------- */
/*  Installation                                 */
/* -------------------------------------------- */

/**
 * Wrap one method of the class `CONFIG[document].documentClass` names, through
 * libWrapper where it is present and by patching the prototype where it is
 * not. A registration that fails costs that one method its conditions and
 * nothing else.
 *
 * @param {"Actor"|"ActiveEffect"} document
 * @param {string} name
 * @param {Function} wrapper  `(wrapped, ...args)`, called with the document as `this`
 * @param {"WRAPPER"|"MIXED"} [type]  libWrapper's wrapper type; "MIXED" lets a wrapper that returns without calling `wrapped` stand
 */
function wrapDocumentMethod(document, name, wrapper, type = "WRAPPER") {
  const proto = CONFIG[document]?.documentClass?.prototype;
  if (typeof proto?.[name] !== "function") {
    console.warn(`${MODULE_ID} | ${name} not found on the ${document} class; conditions do not reach it.`);
    return;
  }
  try {
    if (globalThis.libWrapper?.register) {
      globalThis.libWrapper.register(MODULE_ID, `CONFIG.${document}.documentClass.prototype.${name}`, wrapper, type);
      return;
    }
    const core = proto[name];
    proto[name] = function (...args) {
      return wrapper.call(this, (...inner) => core.apply(this, inner), ...args);
    };
  } catch (error) {
    console.error(`${MODULE_ID} | could not wrap ${name}; conditions do not reach it`, error);
  }
}

/** Wrap one method of the system's actor class. */
const wrapActorMethod = (name, wrapper, type) => wrapDocumentMethod("Actor", name, wrapper, type);

/**
 * Foundry's `toggleStatusEffect`, for an entry that brings others and so has a
 * static `_id`: it finds the entry's effect by that id alone, so a record that
 * holds the status under another id (a cast's, a gear's, a hand's) is never
 * reached and a click adds a second effect. The effects `holdingOnly` finds are
 * ended with the entry's own in one call, so one click clears the tile whichever
 * made it; a forced-active ask over such an effect finds the status already on.
 * An effect that holds another status beside it is left, as Foundry leaves it.
 */
async function onToggleStatusEffect(wrapped, statusId, options = {}) {
  // A condition with a row of figures about to be made stores them from the table, which is loaded first.
  if (options?.active !== false) await ensureFiguresFor([statusId]);
  const entry = CONFIG.statusEffects?.find?.((s) => s.id === statusId);
  if (!entry?._id || entry._id !== conditionEffectId(statusId)) return wrapped(statusId, options);
  const others = holdingOnly(this, statusId).filter((id) => id !== entry._id);
  if (!others.length) return wrapped(statusId, options);
  if (options?.active) return true;
  const own = this.effects.has(entry._id) ? [entry._id] : [];
  await this.deleteEmbeddedDocuments("ActiveEffect", [...others, ...own]);
  return false;
}

/**
 * Light the token HUD tile of each entry that brings others while an effect
 * `holdingOnly` its status stands: Foundry lights a tile only for the effect
 * under the entry's static `_id`, and its click reads the tile's `active` class
 * to say which way to toggle.
 */
function lightHeldTiles(hud, html) {
  const root = elementOf(html);
  const actor = hud?.document?.actor ?? hud?.actor;
  if (!root || !actor) return;
  for (const entry of CONFIG.statusEffects ?? []) {
    if (!entry?._id || entry._id !== conditionEffectId(entry.id)) continue;
    if (!holdingOnly(actor, entry.id).length) continue;
    for (const tile of root.querySelectorAll(".effect-control[data-status-id]")) {
      if (tile.dataset.statusId === entry.id) tile.classList.add("active");
    }
  }
}

/**
 * Foundry's `shouldApplyChange`, asked once per change of every active effect as
 * an actor prepares: the wrapped answer comes first and a refusal stands, then
 * the change must count (`countsOnce`), so a condition set twice, or brought by
 * a state beside a hand-set one, applies once. This wrapper is the method's one
 * owner. A throw in this module's part is logged and the wrapped answer stands.
 */
function onShouldApplyChange(wrapped, ...args) {
  const applies = wrapped(...args);
  if (!applies) return applies;
  try {
    return countsOnce(this, args[0]);
  } catch (error) {
    console.error(`${MODULE_ID} | could not tell whether a change counts once; Foundry's answer stands`, error);
    return applies;
  }
}

let effectWrapped = false;

/**
 * Wrap `shouldApplyChange` on the Active Effect class, once. Called while the
 * palette is taken, at `init`: world actors prepare before `ready`, and a wrap
 * installed later would leave their first preparation counting twice.
 */
function wrapEffectFilter() {
  if (effectWrapped) return;
  effectWrapped = true;
  wrapDocumentMethod("ActiveEffect", "shouldApplyChange", onShouldApplyChange);
}

/**
 * The gate on a cast no window or gate takes (`setUnclaimedCastGate`): a spell
 * cast by an actor whose conditions rule casting out. A Player is told and the
 * spell is not spent; a Judge is warned and the cast goes on.
 *
 * @param {Item} item  the spell
 * @returns {boolean} whether the cast goes ahead
 */
function castBarGate(item) {
  const actor = item?.parent;
  const ids = actor ? forbiddenBy(conditionSet(subjectOf(actor)?.statuses ?? []), "cast") : [];
  if (!ids.length) return true;
  const judge = game.user?.isGM === true;
  notifyGuidance("warn", loc(judge ? "notice.castWarned" : "notice.castRefused", { name: actor.name, conditions: list(ids) }));
  return judge;
}

/**
 * Prepare again every actor whose effects store a speed figure: the world's,
 * and the unlinked tokens' of the viewed scene. Actors are prepared before
 * `ready`, where the movement wrap is installed, so until this one's speed
 * reads unslowed. Reads the stored figures only, never a table.
 */
function prepareSlowedAgain() {
  const tokens = (game.scenes?.viewed?.tokens ?? []).filter((token) => !token.actorLink).map((token) => token.actor);
  for (const actor of [...(game.actors ?? []), ...tokens]) {
    if (actor && Object.values(figureValuesOf(actor)).some((row) => row?.speedFactor != null)) actor.reset();
  }
}

/**
 * Put the conditions on every roll they reach. At `ready`: the system's actor
 * class is final there. The attack throw is reached through the attack seam
 * (`patches/attack-throw.mjs`), which carries the figures as labelled
 * modifiers on the system's own throw.
 */
export function installConditionRolls() {
  addAttackContributor(conditionContributor);
  setUnclaimedCastGate(castBarGate);
  wrapActorMethod("rollSave", onRollSave);
  wrapActorMethod("_calculateMovement", onCalculateMovement);
  wrapActorMethod("toggleStatusEffect", onToggleStatusEffect, "MIXED");
  installConditionFigures();
  prepareSlowedAgain();
  Hooks.on("renderTokenHUD", lightHeldTiles);

  // One client lifts, so two Judges at the table do not both delete an effect.
  Hooks.on("combatTurnChange", (combat, prior, current) => {
    if (!isPrimaryGM()) return;
    void onTurnChange(combat, prior, current);
  });
  registerTurnPaths();
  Hooks.on("updateCombatant", (combatant, changed) => {
    if (!isPrimaryGM() || changed?.initiative == null) return;
    onInitiativeRolled(combatant.combat);
  });
  Hooks.on("deleteCombat", (combat) => {
    unrolled.delete(combat.id);
    if (!isPrimaryGM()) return;
    // A state that ends with a turn has no turn left once its fight is gone,
    // unless the creature still fights in another encounter.
    for (const combatant of combat.combatants) {
      const actor = combatant.actor;
      if (!actor) continue;
      const elsewhere = game.combats?.some((c) => c.id !== combat.id && c.combatants.some((x) => x.actor === actor));
      void lift(actor, [...endingAt(actor.statuses, "combat"), ...(elsewhere ? [] : endingAt(actor.statuses, "turn"))]);
    }
  });
  registerLosses();
}
