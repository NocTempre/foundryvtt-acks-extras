/* global game, ui, fromUuid, fromUuidSync, Roll */
/**
 * Casting a spell that has effect rows, and every summoning spell. A claimant
 * on the cast seam (`lib/patches/spell-use.mjs`) takes the cast of a flagged
 * spell on an actor this seat owns, whichever door the player pressed, and
 * declines everything else: a spell with no rows, an actor this seat does not
 * own. A spell whose tradition has a registered procedure
 * (`cast-procedure.mjs`) is taken whatever its rows, and so is a summoning
 * spell of a character, a rowless one too. A monster's attack item is no spell
 * and stays the system's.
 *
 * The cast asks (`apps/cast-dialog.mjs`), refuses before it spends where a
 * Player is blocked and warns a Judge, spends once (`spend()` and, for a
 * vancian tradition, its pool), rolls each row once, has each target's seat
 * roll the save, posts the cast card and applies what the seat may and the GM's
 * client what it may not (`cast-apply.mjs`). A cancel spends nothing.
 *
 * A summoning declares like any cast and asks for its creature and count (the
 * answer's `summon`; the shelf prompt where the dialog gave none). Every
 * refusal lib's placement gives before a click (`summonVerdict`) and a count over
 * the ceiling are verdicts, so they come before the spend. The seat's clicks
 * (`pickPlacement`) come next and make nothing; a cancel there spends nothing,
 * and a declared summons clicks at its turn, where a cancel leaves the
 * declaration standing. The creatures are made only after the spend, the end of
 * the caster's concentration and the tradition's step, and only when the cast
 * proceeds (`APPLY_KINDS.summon.step`). A refusal at the placement is a card
 * line, and the spend stands. A caster who marches inside a party token
 * (`joiningParty`, read when the dialog opens and again on its answer) makes the
 * creatures members of that party: no range, no clicks and no canvas are asked
 * of the cast, and the step joins them instead of placing tokens. The cast
 * leaves the caster a record: the held one
 * for a concentration, else a core-timed one with no clock of this module's own,
 * so its end is announced with Dismiss (`cast-expiry.mjs`).
 *
 * A spell with a seal row has its door picked at the same point, before the
 * spend (`deps.pickDoor`, `lib/door-pick.mjs`): a cancel spends nothing and
 * Enter goes on with the spell's own record and line. A picked door is sealed
 * after the spend (`APPLY_KINDS.seal.step`, `cast-seal-live.mjs`), and the
 * caster's record carries the wall (`sealMark`) whether or not the spell is timed.
 *
 * A row with a throw rides the system's own attack pipeline as the `magic`
 * attack type on a carrier (`lib/patches/attack-throw.mjs`); a row with none
 * is rolled through the same modifier question (`magicDamageSpec`). Both are
 * applied by the cast, never by the system's Apply button.
 */
import { proportionalHeal } from "./proportional-heal.mjs";
import { MODULE_ID, FLAG_SPELL, SPELL_TYPE } from "./constants.mjs";
import { rowsOf, rowsForMode, rowNeedsThrow, savedAfterThrow, throwLeader, hasReversedRows, spellSaves, saveGoverns, keyedRows, effectRowsOf, pickGroups, aimedAtSelf, resistedDamage, rowsOfMode, damageBlank, optionTokenOf, resolvesAtCast, awaitsFail, isRecurring, castersTurnRecurs, recurringRows, castAt, flattenAt, rowAt, readsInvocation, selfAnchors, CAST_MODES } from "./cast-rows.mjs";
import { casterLevel, levelNeeded, invocationLevel, invocationFigure, invocationOffered } from "./cast-level.mjs";
import { askAmount, withAdded } from "./cast-amount.mjs";
import { askEnds } from "./cast-dispel.mjs";
import { CAST_EDIT, changedLines, figureOf, savedState } from "./cast-click.mjs";
import { castAbilityLevel } from "./cast-abilities.mjs";
import { castAbilitiesOf, castSaveParts, abilityDamageContributor } from "./cast-ability-use.mjs";
import { spellCapacity, spendsFromPool, spentBy, spellRead } from "./cast-capacity.mjs";
import { payListsOf } from "./held-lists.mjs";
import { castVerdicts, blocked } from "./cast-plan.mjs";
import { cappedDuration, castDuration, heldByConjuration, rowDuration } from "./cast-duration.mjs";
import { roundsCount, roundsFormulaOf } from "./cast-life.mjs";
import { castMoment, declarationOf, MOMENT } from "./cast-moment.mjs";
import { heldFight } from "./cast-fight.mjs";
import { declaredFightOf } from "./declared-fight.mjs";
import { procedureFor, procedureView, procedureStores, procedureVerdicts, procedureTime, runPerform, runRevert, spellProcedureKind, proceduresReady, withoutMissing, BUCKETS_KEY } from "./cast-procedure.mjs";
import { heldRecordData, endCasterHeld } from "./cast-held.mjs";
import { liveDeclare, answerFromPending, ANSWER_FIELDS } from "./cast-declare.mjs";
import { spellEffectData, spellEffectOf, newCastId } from "./spell-effect.mjs";
import { describeSpellEffect } from "./describe.mjs";
import { requestApply, requestUndo, requestWrite, WRITE_OPS, registerCastRelay, entryId, conditionRecords } from "./cast-apply.mjs";
import { cardOf, postCastCard, updateEntry, addTargets, newTargetKey, registerCastCardHooks, setRowTotal, CARD_ACTIONS, canPressCard, canWriteCard, markReverted } from "./cast-card.mjs";
import { isModRow, modParts, needsBearer, dryYields, modifierFigure, ownSaveRows, spellSaveParts, saveModifierOf, ROW_ON } from "./cast-mods.mjs";
import { modResisted } from "./cast-spared.mjs";
import { poolOf, rangeFeet, rangeVerdicts, targetCount, targetRangeFeet } from "./cast-range.mjs";
import { instanceCount, instanceRow, thrownRow, allocate, assignedOf, wholeSplit } from "./cast-instances.mjs";
import { withOnlyTarget } from "../lib/one-target.mjs";
import { OFF_SCENE, waitingInstances, instancesState, throwInstances, splitFor, pendingRequests, requestOf } from "./cast-throw.mjs";
import { areaExtent } from "./cast-area.mjs";
import { placeOf, kindOf, rowOpens, rowResisted, livesKind, entryOf, pickWeapon, takesTargets, stepOf, lightRowsOnCaster, rollsDispel, writesRecipientRecord } from "./cast-kinds.mjs";
import { castGate, hdOf, targetGate, noSaveResist } from "./cast-gates.mjs";
import { isSummonSpell, resolveSummonRef } from "./summon-spell.mjs";
import { summonRowsOf, summonRowsAt, summonCeiling, summonOffer, summonRoll, judgeSummon, summonIsConjuration } from "./cast-summon.mjs";
import { SEAL_ROW_TYPE } from "./cast-seal.mjs";
import { askSpellDie } from "./spell-die-prompt.mjs";
import { displayDuration, castMagicKind } from "./spell-logic.mjs";
import { spellFailThrow } from "./cast-fail.mjs";
import { failKindFor } from "./daily-study.mjs";
import { signatureOf } from "./signature.mjs";
import { figureValuesOf } from "../lib/condition-figure-keys.mjs";
import { byCookbookId, cookbookId, creatureByCookbookId, libraryTwinReady } from "../lib/library.mjs";
import { sourceReadable } from "../lib/summons-logic.mjs";
import { addSpellUseClaimant, removeSpellUseClaimant } from "../lib/patches/spell-use.mjs";
import { MAGIC_ATTACK_TYPE, spellCarrier, magicDamageSpec, actorToken, addAttackContributor } from "../lib/patches/attack-throw.mjs";
import { asksBoard, keepEntry, mayEditThrows, savedEntry } from "../lib/throw-dialog.mjs";
import { saveThrow, saveSpec } from "../lib/saves.mjs";
import { defenseCite } from "../lib/defenses.mjs";
import { actorAlignment, racesReady } from "../lib/actor-read.mjs";
import { heldAbility } from "../lib/capabilities.mjs";
import { tokenGapFeet } from "../lib/distance-units.mjs";
import { spellLevelCap, spellTypeCap } from "../lib/vocab.mjs";
import { isMagical } from "../lib/item-model.mjs";
import { holdOnce } from "../lib/hold-once.mjs";
import { makeLoc } from "../lib/util.mjs";
import { TEMPLATE_TYPE } from "../lib/constants.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { castGear } from "./cast-gear.mjs";
import { powerLevel, powerLimits, powerOfSpell, powerSpellReady, spellOfUuid } from "./item-spell.mjs";
import { POWER_ACTIVATION } from "./item-power.mjs";
import { spanSeconds } from "../lib/world-time.mjs";

/** Lib's `gmReachable`, loaded when a press asks: the transport joins its seat's election as it loads, so this file stays loadable without a running game. */
const gmReachable = async () => (await import("../lib/sockets.mjs")).gmReachable();

/** The category of a class's own power (`ABILITY_CATEGORIES`). */
const CLASS_POWER = "classPower";

/** The claimant's key on the cast seam. */
export const CAST_SPELL_KEY = `${MODULE_ID}.magic.castSpell`;

/** The world lookups the rows and the twin need. */
const worldLookups = () => ({ byCookbookId, fromUuidSync: (uuid) => fromUuidSync(uuid) });

/** The cast's strings. */
const CAST_PREFIX = "ACKS-MAGIC.cast";
const loc = makeLoc(CAST_PREFIX);

/** The door seal's strings: its pick's words and the reasons a seal is refused. */
const SEAL_PREFIX = "ACKS-MAGIC.castSeal";
const sealLoc = makeLoc(SEAL_PREFIX);

/** The raw spell flag of an item. */
const flagOf = (item) => item?.flags?.[MODULE_ID]?.[FLAG_SPELL] ?? {};

/** Does the spell hold a summon row, or print as a summoning? A summon row on an item that is no character's summoning spell is declined. */
const summoning = (item) => isSummonSpell(item) || effectRowsOf(item).some((row) => row.type === "summon");

/** Whether a power is cast as a spell is: a scroll read aloud, or an ability that casts the spell itself or takes a round over it. */
const castsAsSpell = (/** @type {import("./item-power.mjs").ItemPower} */ { activation }) => activation === POWER_ACTIVATION.round || activation === POWER_ACTIVATION.spell;

/** @typedef {"normal"|"reversed"} CastForm */

/** The form an answer names where the cast offers it, else the first offered. */
const formOffered = (/** @type {CastForm[]} */ forms, /** @type {unknown} */ named) => forms.find((form) => form === named) ?? forms[0] ?? CAST_MODES.normal;

/** The forms the caster knows, as a cast's world reads them (`formsKnown`). */
const formsIn = (/** @type {unknown} */ world) => /** @type {{forms?: CastForm[]|null}} */ (world).forms ?? null;

/** The forms of a spell a cast offers, the one it opens on first; an ability casts its own form alone. */
function formsOf(/** @type {object[]} */ rows, /** @type {import("./item-power.mjs").ItemPower|null} */ power, /** @type {unknown} */ world) {
  if (!hasReversedRows(rows)) return [CAST_MODES.normal];
  if (power?.ability) return [power.mode];
  return (power?.mode ?? formsIn(world)?.[0]) === CAST_MODES.reversed ? [CAST_MODES.reversed, CAST_MODES.normal] : [CAST_MODES.normal, CAST_MODES.reversed];
}

/**
 * What the caster has on that shuts out this cast (`cast-gear.mjs`): a spell of the class's lists or a class power, never an item's.
 * @param {unknown} spell
 * @param {boolean} listed  a list of the class casts it
 */
function gearAgainst(spell, listed) {
  const { parent, carrier } = /** @type {{parent: unknown, carrier?: {getFlag: (scope: string, key: string) => unknown}}} */ (spell);
  const power = powerOfSpell(spell);
  const extras = /** @type {{category?: string}|undefined} */ (power?.ability ? carrier?.getFlag(MODULE_ID, "extras") : undefined);
  const applies = power ? extras?.category === CLASS_POWER : listed;
  return applies ? castGear(parent) : null;
}

/** What `readWorld` found of the caster's gear. */
const gearIn = (/** @type {unknown} */ read) => /** @type {{gear?: import("./cast-gear.mjs").GearFinding|null}} */ (read).gear ?? null;

/**
 * What a cast that takes no slot leaves unread. A cast from a project was the project: no slot, no turn, no
 * declaration and no tradition procedure (its throw and its spends) stand behind it. An item's power spends the item;
 * it reads the turn only where it is declared as a spell is, and the class list only where it asks for one.
 * @param {unknown} read  the world as `deps.read` answers it
 * @param {import("./item-power.mjs").ItemPower|null} power
 */
function slotless(read, power) {
  const world = /** @type {{offList?: boolean}} */ (read);
  const free = { ...world, capacity: null, offList: power?.list === true && world.offList === true, bookOnly: false, cap: null, tradition: null, forms: null };
  return power && castsAsSpell(power) ? free : { ...free, combat: null, combatant: null, declarations: [], prepareSpell: false };
}

/**
 * Does this claimant take this cast? A flagged spell item on an actor this
 * seat owns whose tradition has a registered procedure (rows or not), that is
 * marked a ritual (rows or not), or that is a character's summoning spell
 * (rows or not), else one with rows of its own or its twin's and no summon row.
 * @param {Item} item
 * @param {{byCookbookId: Function, fromUuidSync: Function}} [lookups]
 * @param {((actor: object) => object|null)|null} [classFor]  the classes feature's `classForActor`, which tells the tradition that cast the spell; without it no procedure is found
 * @param {string|null} [prefer]  the key of the tradition the cast was pressed under
 */
export function castSpellClaims(item, lookups = worldLookups(), classFor = null, prefer = null) {
  if (item?.type !== SPELL_TYPE || item.parent?.isOwner !== true) return false;
  const flag = item.flags?.[MODULE_ID]?.[FLAG_SPELL];
  if (!flag || typeof flag !== "object" || !Object.keys(flag).length) return false;
  if (spellProcedureKind(item, classFor, prefer)) return true;
  // A ritual is opened as a project whatever rows it has and whichever tradition cast it.
  if (flag.ritual === true) return true;
  if (isSummonSpell(item)) return true;
  if (summoning(item)) return false;
  return rowsOf(item, lookups).rows.length > 0;
}

/**
 * Whether the window takes a spell with nothing to apply all the same: a press for the board opens it for any spell the
 * seat owns, and figures saved there are read by each later click. A summoning the window does not make stays declined.
 * @param {Item} item
 * @param {{event?: Event} | undefined} options
 * @param {unknown} user
 * @returns {boolean}
 */
function boardClaims(item, options, user) {
  if (item.type !== SPELL_TYPE || item.parent?.isOwner !== true || summoning(item)) return false;
  return Boolean(savedEntry(item, CAST_EDIT)) || (asksBoard(options?.event) && mayEditThrows(user));
}

/** The class wait the classes feature injected through `registerCastSpell`, for a run that has no claimant's wait behind it (`castFromProject`, a hand call). */
let classReader = null;

/** A summon row's ref that names a document by uuid, which `liveResolveRef` loads itself. */
const UUID_REF = /^(uuid:|Actor\.|Compendium\.)/;

/** Run one wait of a cast's readiness; one that throws is reported and no longer holds the cast. */
async function waitFor(wait) {
  try {
    await wait();
  } catch (error) {
    console.error(`${MODULE_ID} | a cast's wait failed; the cast does not wait for it`, error);
  }
}

/**
 * Resolves once what the cast reads synchronously is held: the spell's library
 * twin (its rows, summon rows and casting time), the caster's bound class, the
 * tables its class's procedures read, the classes and races a character's kinds
 * read (`racesReady`), and the creature a summon row names by its importer id.
 * The twin loads first, since the summon rows may be its own. A wait that fails is reported and does not stop the cast.
 * @param {Item} spell
 * @param {((actor: object) => Promise<object|null>)|null} [classForAsync]  the classes feature's `classForActorAsync`; absent, the one `registerCastSpell` was given
 */
export async function castReady(spell, classForAsync = classReader) {
  await waitFor(() => powerSpellReady(spell) ?? libraryTwinReady(spell));
  let refs = [];
  await waitFor(async () => {
    refs = [...new Set(summonRowsOf(spell, worldLookups()).map((row) => row.ref).filter((ref) => ref && !UUID_REF.test(ref)))];
  });
  await Promise.all([
    waitFor(async () => proceduresReady(await classForAsync?.(spell?.parent))),
    waitFor(() => racesReady()),
    ...refs.map((/** @type {string} */ ref) => waitFor(() => creatureByCookbookId(ref))),
  ]);
}

/** The casting time the spell prints: the copy's own, else its library twin's where the copy prints none. */
export function castTimeOf(spell, lookups) {
  const own = flagOf(spell).castingTime;
  if (own?.shape) return own;
  const id = spell?.flags?.[MODULE_ID]?.cookbook?.id;
  const twin = id ? lookups?.byCookbookId?.("Item", id) : null;
  return flagOf(twin).castingTime ?? own ?? null;
}

/**
 * The duration of a cast: the spell's own duration object, else its twin's, with the
 * resolved level. In the reversed mode the reverse's own duration (`reversedDuration`,
 * the copy's else its twin's) stands where it prints a shape, and the plain duration
 * where it does not.
 */
export function castDurationOf(spell, lookups, level, roll, mode = CAST_MODES.normal) {
  const printed = durationShapeOf(spell, lookups, mode);
  // An item's power is held to the item's own longest times.
  return cappedDuration(castDuration(printed, { casterLevel: level, roll }), { ...powerLimits(spell), shape: printed?.shape, roll, secondsOf: spanSeconds });
}

/** The duration object a cast reads (the spell's own, else its twin's; the reverse's in the reversed mode where it prints one): the imported shape, not yet resolved at a level. */
export function durationShapeOf(spell, lookups, mode = CAST_MODES.normal) {
  const own = flagOf(spell);
  const id = spell.flags?.[MODULE_ID]?.cookbook?.id;
  const twin = id ? lookups?.byCookbookId?.("Item", id) : null;
  if (mode === CAST_MODES.reversed) {
    const reverse = own.reversedDuration?.shape ? own.reversedDuration : flagOf(twin).reversedDuration;
    if (reverse?.shape) return reverse;
  }
  return own.duration?.shape ? own.duration : (flagOf(twin).duration ?? own.duration);
}

/**
 * The roll spec of one row, as the cast and its relay both read it: a damage row
 * through lib's magic question, a heal row its own dice. A row with no throw
 * rolls once for all its instances, so its roll is scaled by its count at the
 * card's caster level (`cast-instances.mjs`), here, where both clients read it,
 * so the roll and its bounds are one formula. A row with a throw is the spec of
 * one instance.
 */
export async function rowSpecOf(caster, spell, card, keyed) {
  const row = (rowNeedsThrow(keyed.row) ? thrownRow : instanceRow)(keyed.row, card.casterLevel?.value);
  const { key } = keyed;
  if (row.type === "heal") return row.roll ? { formula: (await proportionalHeal({ spell, targets: card.targets })) ?? String(row.roll), data: caster.getRollData?.() ?? {} } : null;
  if (row.type !== "damage") return null;
  const carrier = spellCarrier(caster, row, { spell, castId: card.castId, rowKey: key });
  return magicDamageSpec(caster, carrier);
}

/** The begun fight that holds this actor on a scene it stands on, with the actor's combatant in it; null where there is none. */
const castFight = (actor) => heldFight(actor);

/** The figures of `castFiguresOf` as the spell prints them, before the invocation scale is read. */
function rawFiguresOf(spell, lookups) {
  const own = flagOf(spell);
  const id = spell?.flags?.[MODULE_ID]?.cookbook?.id;
  const twin = (!own.range?.shape || !own.target?.model) && id ? flagOf(lookups?.byCookbookId?.("Item", id)) : {};
  return {
    range: own.range?.shape ? own.range : (twin.range ?? own.range ?? null),
    target: own.target?.model ? own.target : (twin.target ?? own.target ?? null),
    // The page reference of whichever copy the range is read from.
    cite: (own.range?.shape ? own.cite : (twin.cite || own.cite)) ?? "",
  };
}

/**
 * The save a cast of this spell reads: the copy's own where it names a category, else
 * its library twin's, as the rows and the figures are read. A copy made before the
 * twin's save was imported holds none of its own.
 */
export function saveOf(spell, lookups) {
  const own = flagOf(spell).save;
  if (own?.category) return own;
  const id = spell?.flags?.[MODULE_ID]?.cookbook?.id;
  return (id ? flagOf(lookups?.byCookbookId?.("Item", id)).save : null) ?? own ?? null;
}

/**
 * The spell's range and target figures: the copy's own, else its library
 * twin's where the copy prints none (the twin is read as the duration's is).
 * A figure keyed on the invocation level is read at `at` (`flattenAt`): null
 * below its first rung and with no level set. The spell's own range is a
 * distance and never follows the level; the target's own (`target.range`) may.
 * `reads` says, per figure, whether the raw one was keyed on the invocation
 * level, which the flatten leaves no sign of (`targetCount`, `targetRangeFeet`).
 *
 * @param {{invocationLevel?: number|null}|null} [at]
 * @returns {{range: object|null, target: object|null, cite: string, reads: {count: boolean, range: boolean}}}
 */
export function castFiguresOf(spell, lookups, at = null) {
  const raw = rawFiguresOf(spell, lookups);
  const { range, target, cite } = raw;
  return { ...flattenAt({ range, target }, at), cite, reads: { count: readsInvocation([target?.count, target?.countStep]), range: readsInvocation(target?.range) } };
}

/**
 * The figures the target gates read (`cast-gates.mjs`): the Hit Dice cap from the
 * target figures (the copy's own, else its twin's, as `castFiguresOf` reads
 * them) and the Hit Dice below which no save is made from the copy's own save.
 * The cast, the card's presses and the relay's GM client all read them here, so
 * a gate is the same on each. `spell` is the spell as a record's immunity names
 * it (`{id, provides}`: the definition id the record stacks as, and its kinds), null for a spell with neither.
 * The figures are read at `at`, the invocation level (`castFiguresOf`), and
 * `reads` is that function's, for the count (`targetCount`).
 *
 * @param {{invocationLevel?: number|null}|null} [at]
 */
export function castGateExtrasOf(/** @type {Parameters<typeof spellKindsOf>[0]} */ spell, /** @type {Parameters<typeof spellKindsOf>[1]} */ lookups, at = null) {
  const id = cookbookId(spell) || null;
  const figures = castFiguresOf(spell, lookups, at);
  const provides = spellKindsOf(spell, lookups);
  return { target: figures.target, reads: figures.reads, save: flattenAt(saveOf(spell, lookups), at), spell: id || provides.length ? { id, provides } : null };
}

/** The schools a spell item stores. */
const schoolsOf = (/** @type {object | null | undefined} */ item) => Array.from(/** @type {{schools?: string[]}} */ (flagOf(item)).schools ?? []);

/**
 * The kinds of spell the stat line prints (its schools) and its level, each as the `kw:spell-` capability a
 * record's immunity names it by; the kinds are the copy's own, else its library twin's.
 * @param {{system?: {lvl?: number}, flags?: Record<string, {cookbook?: {id?: string}}>}|null} spell
 * @param {{byCookbookId?: (type: string, id: string) => object|null}|null} [lookups]
 * @returns {string[]}
 */
function spellKindsOf(spell, lookups) {
  const id = spell?.flags?.[MODULE_ID]?.cookbook?.id;
  const twin = id ? lookups?.byCookbookId?.("Item", id) : null;
  const kinds = [spell, twin].map((/** @type {object | null | undefined} */ item) => schoolsOf(item)).find((list) => list.length) ?? [];
  const level = Number(spell?.system?.lvl);
  return [...kinds.map(spellTypeCap), ...(level > 0 ? [spellLevelCap(level)] : [])];
}

/**
 * Does a cast of this spell read the invocation level: a row bounded by it or
 * keyed on it among the spell's `rows`, or a range, target or save figure
 * keyed on it? Read off the raw rows and figures, which a gate and a flatten
 * leave no sign in with no level set.
 *
 * @param {object[]} rows  the spell's rows (`rowsOf`), the cast's mode's or all of them
 */
export const castReadsInvocation = (spell, lookups, rows) => {
  const { range, target } = rawFiguresOf(spell, lookups);
  return readsInvocation([rows, range, target, saveOf(spell, lookups)]);
};

/**
 * What the spell's range and target count say of the targeted tokens at a caster
 * level: the range verdict inputs (`cast-range.mjs`) and the count cap, each
 * null or empty where the import read nothing. A per-level figure reads only
 * once a level is known.
 * A cast whose rows open no entry for a target (`takesTargets`) measures none:
 * `takes` false answers no range verdict and no count.
 * The count and the target's own range are read at the invocation level
 * `invocation` where they are keyed on it (`figures.reads`); `countParts` are
 * what the count is made of.
 * @param {{figures: {range: object|null, target: object|null, reads?: {count?: boolean, range?: boolean}}, level: number|null, invocation?: number|null, tokens: object[], gaps?: Record<string, number|null>, takes?: boolean}} from
 * @returns {{range: ReturnType<typeof rangeVerdicts>, count: number|null, countParts: object[], pool: {max: number|null, total: number}|null}}
 */
export function castReach({ figures, level, invocation = null, tokens, gaps = {}, takes = true }) {
  if (!takes) return { range: rangeVerdicts({}), count: null, countParts: [], pool: null };
  const target = figures?.target ?? {};
  const area = target.area ?? {};
  const figure = (value) => modifierFigure({ value }, level);
  const extent = areaExtent({ measure: area.measure, size: figure(area.size), width: figure(area.width), height: area.height, unit: area.unit });
  const range = rangeVerdicts({
    targets: tokens.map((token) => ({ key: token.uuid, name: targetOf(token).name })),
    gaps,
    rangeFeet: targetRangeFeet({ range: figures?.range, target, reads: figures?.reads?.range === true }, level, invocation),
    extent,
    model: target.model,
  });
  const counted = targetCount(target, level, { reads: figures?.reads?.count === true, invocation });
  return { range, count: counted.value, countParts: counted.parts, pool: poolOf(target, level, tokens.map((/** @type {{actor?: Parameters<typeof hdOf>[0]}} */ token) => hdOf(token.actor))) };
}

/**
 * Hand a finished cast to the scene's record, where the run's deps keep one.
 * @param {unknown} deps
 * @param {Record<"caster"|"spell"|"castId"|"signature", unknown>} cast
 * @returns {Promise<void>}
 */
async function noted(deps, cast) {
  await /** @type {{trace?: (cast: unknown) => Promise<void>}} */ (deps).trace?.(cast);
}

/**
 * What a cast reads of its caster before any target: the tradition that cast the
 * spell, what that tradition has left of the spell's level (`capacity`), and the
 * figures the caster level resolves from (`level`, which `casterLevel` takes).
 * Synchronous and free of the seat, so the castable-spell register reads it too
 * (`repertoire.mjs`). The caller reads the actor's class and pools, which
 * need the classes feature this file does not import.
 *
 * @param {Actor} actor  the caster
 * @param {Item} spell
 * @param {{classItem?: object|null, pools?: object[], capAt?: ((classItem: object|null, tradition: object|null, level: number) => number|null)|null, tradition?: string|null}} [from]  `classForActor(actor)` and `poolState(actor)`, and the classes feature's `traditionCapAt` where it has one; with none the tradition has no cap. `tradition` is the key of the class's tradition the cast goes through: where the spell stands on it the reading is taken under it, else under the first the spell stands on
 * @returns {{found: {tradition: object, spellLevel: number|null}|null, spellLevel: number|null, offList: boolean, bookOnly: boolean, capacity: ReturnType<typeof spellCapacity>["capacity"], cap: number|null, level: {matched: boolean, classLevel: number, ladder: object|null, monsterLevel: number}}}
 *   `bookOnly`: the spell is kept in the spell book, outside the repertoire of the list it is cast through (`spellCapacity`)
 */
export function castReading(actor, spell, { classItem = null, pools = [], capAt = null, ladderOf = null, tradition = null } = {}) {
  const castsAt = (level) => actor.items.filter((i) => i.type === SPELL_TYPE && Number(i.system?.lvl) === level).reduce((sum, i) => sum + (Number(i.system?.cast) || 0), 0);
  const { found, spellLevel, offList, bookOnly, capacity } = spellCapacity({ casting: classItem?.system?.casting, pools, coreSpells: actor.system?.spells, castsAt, spell: spellRead(spell), prefer: tradition });
  const ladderKey = found?.tradition?.casterLevel;
  const ladder = ladderKey ? ((classItem?.system?.ladders ?? []).find((l) => l.key === ladderKey) ?? { values: [] }) : null;
  // The tradition's invocation-level cap at the class level, where the classes feature reads one.
  const cap = found && typeof capAt === "function" ? invocationFigure(capAt(classItem, found.tradition, actor.system?.details?.level)) : null;
  return {
    found,
    spellLevel,
    offList,
    bookOnly,
    capacity,
    cap,
    // The ladder the tradition's cap is read from, `{key, label, top}`, which bounds the invocation-level menu; null where it names none.
    ladder: found && typeof ladderOf === "function" ? (ladderOf(classItem, found.tradition) ?? null) : null,
    level: {
      matched: Boolean(found),
      classLevel: actor.system?.details?.level,
      ladder,
      monsterLevel: actor.getFlag?.(MODULE_ID, "extras")?.spellcasting?.level,
    },
  };
}

/**
 * What a cast in a form its caster doesn't know is told (`formsKnown`): a warning for every seat, or null.
 * @param {unknown} doc
 * @param {unknown} world  the cast's reading
 * @param {CastForm} form
 */
function formNote(doc, world, form) {
  const known = formsIn(world);
  if (!known || known.includes(form)) return null;
  const spell = /** @type {{name: string, parent: {name: string}}} */ (doc);
  return { notice: loc(`form.${form}`, { name: spell.parent.name, spell: spell.name }), tip: loc("form.tip") };
}

/**
 * @param {unknown} spell
 * @param {import("./spell-forms-live.mjs").CastingList | null | undefined} tradition
 */
async function knownFormsOf(spell, tradition) {
  const { formsKnown } = await import("./spell-forms-live.mjs");
  return formsKnown(spell, tradition);
}

/**
 * The formula the caster goes without, which makes this spell alone fail (`cast-fail.mjs`); an item's power needs none.
 * @param {unknown} spell
 * @param {import("./spell-known-live.mjs").CastingList | null | undefined} tradition
 * @param {unknown} itemLevel
 */
export async function goneOf(spell, tradition, itemLevel) {
  const { formulaGone } = await import("./spell-known-live.mjs");
  return formulaGone(spell, tradition, { needed: !itemLevel && !powerOfSpell(spell) });
}

/**
 * The failure throw of one cast of a spell its caster holds, for the cast window and the cast gate alike; none for an item's power that is no cast of a spell.
 * @param {Item} spell
 * @param {Actor} actor  the caster
 * @param {{statuses: Iterable<string>, tradition: import("./spell-known-live.mjs").CastingList | null, rollDie?: (formula: string) => Promise<{total: number}>, formula?: {name: string, at: string} | null}} cast
 */
export async function failThrowOf(spell, actor, { statuses, tradition, rollDie, formula }) {
  const power = powerOfSpell(spell);
  if (power && !castsAsSpell(power)) return null;
  const kind = castMagicKind({ tradition, extras: flagOf(spell), systemClass: spell.system?.class });
  return spellFailThrow({ statuses, kind: failKindFor(actor, tradition, kind), rollDie, values: figureValuesOf(actor), formula });
}

/**
 * The reading of the live world a cast needs, in one place. `options.tradition`
 * is the key of the class's tradition the cast was pressed under.
 */
async function readWorld(spell, options = {}) {
  const actor = spell.parent;
  const { classForActor, classDocuments } = await import("../classes/registry.mjs");
  // A namespace, so the cap reads where the classes feature has one and is null where it has not.
  const casting = await import("../classes/casting.mjs");
  const classItem = classForActor(actor);
  const itemLevel = powerLevel(spell, powerOfSpell(spell) ? await classDocuments() : []);
  const { found, offList, bookOnly, capacity, level, cap, ladder } = castReading(actor, spell, { classItem, pools: casting.poolState(actor), capAt: casting.traditionCapAt, ladderOf: casting.traditionCapLadder, tradition: typeof options?.tradition === "string" ? options.tradition : null });
  const tradition = found?.tradition ?? null;
  const records = [...(actor.effects ?? [])].map((e) => spellEffectOf(e)).filter(Boolean);
  const fight = castFight(actor);
  const casterToken = actorToken(actor);
  return {
    actor,
    casterToken,
    combat: fight?.combat ?? null,
    combatant: fight?.combatant ?? null,
    held: records.some((r) => r.role === "caster" && r.held),
    declarations: records.filter((r) => r.pending),
    prepareSpell: fight?.combatant?.flags?.acks?.prepareSpell === true,
    statuses: [...(actor.statuses ?? [])],
    capacity,
    // Is the spell on no list the class casts from (`isOffList`)? Such a cast has no tradition and spends no slot.
    offList,
    // Is the spell kept in the spell book, outside the repertoire of the list it is cast through?
    bookOnly,
    cap,
    ladder,
    level: itemLevel ? { item: itemLevel } : level,
    // The class and the tradition that cast the spell: the tradition's kind is what finds its procedure.
    classItem: classItem ?? null,
    tradition,
    formula: await goneOf(spell, tradition, itemLevel),
    gear: gearAgainst(spell, Boolean(found)),
    // The forms of a reversible spell the caster knows, the first of them the one a cast opens on.
    forms: await knownFormsOf(spell, tradition),
  };
}

/**
 * The caster level a held spell is cast at before a hand types one: the class's, the item's or the creature's, as the cast works it out, else its holder's own level.
 * @param {Item} spell
 * @returns {Promise<number>} one for a spell nobody holds
 */
export async function heldCasterLevel(spell) {
  if (!spell.parent) return 1;
  await castReady(spell);
  const { level } = await readWorld(spell);
  const lookups = worldLookups();
  const [form] = formsOf(rowsOf(spell, lookups).rows, powerOfSpell(spell));
  return castAbilityLevel(casterLevel(level), castAbilitiesOf(spell.parent, spell, lookups, form).casterLevel).value ?? (Number(spell.parent.system.details?.level) || 1);
}

/**
 * The tokens this seat has targeted (token documents with an actor), and the
 * centre-to-centre gap in feet from the caster's token to each; null where it
 * cannot be measured (no caster token, another scene). `game.user.targets` is
 * per user, so a Player's seat reads its own.
 *
 * @param {object|null} casterToken
 * @returns {{tokens: object[], gaps: Record<string, number|null>}}
 */
export function readTargets(casterToken) {
  return seatOf(casterToken, [...(game.user.targets ?? [])].map((t) => t.document ?? t).filter((t) => t?.actor));
}

/** A seat's tokens with the gap in feet from the caster's token to each. */
const seatOf = (casterToken, tokens) => ({ tokens, gaps: Object.fromEntries(tokens.map((t) => [t.uuid, tokenGapFeet(casterToken, t)])) });

/**
 * The caster as the one target of its own cast: its token, or itself where it has none on the scene.
 * @param {{uuid: string, name: string}} caster
 * @param {unknown} token
 * @returns {{tokens: object[], gaps: Record<string, number|null>}}
 */
function casterSeat(caster, token) {
  const seat = /** @type {{uuid: string}} */ (token ?? { documentName: "Actor", uuid: caster.uuid, name: caster.name, actor: caster });
  return { tokens: [seat], gaps: { [seat.uuid]: 0 } };
}

/**
 * The tokens a declaration named, found again at the caster's turn: the seat they
 * make, and the uuids of those that are gone (a deleted token, scene or actor).
 *
 * @param {string[]} uuids  the declaration's stored targets
 * @param {object|null} casterToken
 * @returns {Promise<{tokens: object[], gaps: Record<string, number|null>, gone: string[]}>}
 */
export async function declaredSeat(uuids, casterToken) {
  const tokens = [];
  const gone = [];
  for (const uuid of uuids) {
    const found = await fromUuid(uuid).catch(() => null);
    if (found?.documentName === "Token" && found.actor) tokens.push(found);
    else gone.push(uuid);
  }
  return { ...seatOf(casterToken, tokens), gone };
}

/**
 * Make the given tokens this user's targets and no others, so the canvas shows
 * the seat the card is made for. A token with no canvas object (another scene)
 * has nothing to target and stays in the seat only.
 * @param {object[]} tokens  token documents
 */
export function retarget(tokens) {
  const objects = tokens.map((t) => t.object).filter((o) => o?.setTarget);
  if (!objects.length) {
    for (const t of [...(game.user.targets ?? [])]) t.setTarget?.(false, { releaseOthers: false });
    return;
  }
  objects.forEach((object, i) => object.setTarget(true, { releaseOthers: i === 0 }));
}

/** A target as the card keeps it. */
const targetOf = (token) => ({ uuid: token.uuid, name: token.name || token.actor?.name || "" });

/** A target as the dialog's bucket draws it: the card's fields and the token's picture. */
const bucketOf = (token) => ({ ...targetOf(token), img: token.texture?.src || token.actor?.img || "" });

// The ruling-14 kinds that write the recipient's record are the dispatch's (`cast-kinds.mjs`); the cast's tests reach them here.
export { RECORD_KINDS, writesRecipientRecord } from "./cast-kinds.mjs";

/** The Roll of one non-thrown row, with the figures the card shows. */
export async function rollRow(caster, spell, card, keyed) {
  const spec = await rowSpecOf(caster, spell, card, keyed);
  if (!spec) return { total: null, formula: "", detail: "", roll: null };
  const roll = await new Roll(spec.formula, spec.data).evaluate();
  return { total: roll.total, formula: spec.formula, detail: String(roll.result ?? roll.total), roll };
}

/**
 * A save's resist, as the card keeps it, or null where the creature has no
 * stored target. `against` is the caster and its token, what the throw is made
 * against, and `bearerToken` the saver's own; the relay recomputes the target
 * with the same two, so a scoped figure never reads as a forged one.
 *
 * `damage` is what the save resists (`cast-rows.mjs` `resistedDamage`): the
 * target's defenses against it join the throw (`lib/saves.mjs`). A target immune
 * to all of it passes with no roll, and its resist is `{success: true, total:
 * null, auto: {label, source, types, cite}}`. A defense case the module does not
 * price is listed as `defensePending` and changes nothing in the throw.
 *
 * `gate` is the spell-wide gate of this target (`cast-gates.mjs`): a target it
 * leaves unaffected rolls nothing and keeps no resist, and a target below the Hit
 * Dice that save rolls nothing and keeps a failed save marked as no save
 * (`noSaveResist`).
 *
 * `parts` are the caster's abilities' parts on the throw (`castSaveParts`): the
 * relay and every press that rolls a cast's save pass the same ones.
 *
 * `ownRows` are the spell's own save rows (`ownSaveRows`): each is tested for this
 * saver by lib, a row that holds is a part of the throw, and one that cannot be
 * told yet is kept on the resist as `pendingParts`, never added to the number.
 *
 * The resist keeps the die's first face as `natural` beside the `total`: `success` is the
 * save reader's (`saveSucceeds`) on both, and the relay recomputes it from the same two.
 */
export async function rollResist(actor, save, situational, { against = null, bearerToken = null, damage = null, gate = null, parts = [], ownRows = [] } = {}) {
  if (gate?.affected === false) return { resist: null, roll: null };
  if (gate?.noSave === true) return { resist: noSaveResist(save, gate.why), roll: null };
  const made = await saveThrow(actor, save.category, { situational, against, bearerToken, damage, parts, ownRows });
  const auto = made.auto ?? null;
  if (!auto && (made.target == null || made.total == null)) return { resist: null, roll: null };
  const { roll, ...kept } = made;
  const pending = (kept.pending ?? []).filter((p) => p.when === "defense").map(({ label, why }) => ({ label, ...(why ? { why } : {}) }));
  const undecided = (kept.pending ?? []).filter((p) => p.label && p.when !== "defense").map(({ label, value, when }) => ({ label, value, when }));
  const resist = {
    kind: "save",
    category: save.category,
    formula: kept.formula,
    total: auto ? null : kept.total,
    natural: auto ? null : kept.natural,
    target: kept.target,
    baseTarget: kept.baseTarget,
    success: kept.success,
    ...(auto ? { auto: { label: auto.label, source: auto.source, types: [...auto.types], cite: defenseCite(actor) } } : {}),
    parts: kept.parts.map(({ key, label, value }) => ({ key, label, value })),
    ...(pending.length ? { defensePending: pending } : {}),
    ...(undecided.length ? { pendingParts: undecided } : {}),
  };
  return { resist, roll };
}

/** @typedef {{uuid: string, name?: string, actor: Actor}} TokenRead */

/** @typedef {NonNullable<ReturnType<typeof targetGate>["allowed"]> & {rows: string[]}} LetIn Why a target a Judge let in was refused, and the rows that refused it. */

/**
 * A token's gate for each row a cast opens, whether a Judge let it in (`allowed`, token uuids), and in `passed` what its target keeps of that.
 * @param {TokenRead} token
 * @param {Array<{key: string, row: import("./cast-rows.mjs").SpellRow}>} entered
 * @param {{extras: import("./cast-gates.mjs").GateExtras, level: number|null, allowed: string[]|undefined}} from
 * @returns {{gates: Record<string, ReturnType<typeof targetGate>>, letIn: boolean, passed: {allowed?: LetIn}}}
 */
function gatesOf(token, entered, { extras, level, allowed = [] }) {
  const letIn = allowed.includes(token.uuid);
  const read = entered.map(({ key, row }) => ({ key, row, gate: targetGate({ actor: token.actor, extras, row, level, allowed: letIn }) }));
  const past = read.filter(({ row, gate }) => gate.allowed && !aimedAtSelf(row));
  const why = past[0]?.gate.allowed;
  return { gates: Object.fromEntries(read.map(({ key, gate }) => [key, gate])), letIn, passed: why ? { allowed: { ...why, rows: past.map(({ key }) => key) } } : {} };
}

/**
 * What leaves each token out of a whole cast (`castGate`), by its uuid.
 * @param {TokenRead[]} tokens
 * @param {Omit<Parameters<typeof castGate>[0], "actor">} from
 */
const castGatesOf = (tokens, from) => Object.fromEntries(tokens.map(({ uuid, actor }) => [uuid, castGate({ actor, ...from })]));

/**
 * The targets, each with the resist it rolled, and the entries each row opens:
 * a thrown row waits for its throw and the rest wait for their application.
 * Targets the cast is aimed at take the rows that are not the caster's own;
 * the caster, where a row is, takes the rest.
 *
 * `extras` are the gates' figures (`castGateExtrasOf`) and the card's caster level
 * is the level they are read at. A condition row that lasts a number of rounds
 * opens its entry with `life {kind, count, formula, detail}`, the formula rolled
 * once for that target's record (`count` null where it is blank or will not
 * roll). A target a row's gate leaves unaffected has the
 * entry `{state: "exempt", gate}` for that row, a thrown row's included: nothing
 * is rolled, written or recorded for it. A target the spell's gate leaves with
 * no save keeps the failed resist that says so (`rollResist`). The caster's own
 * target is gated by none. With no `extras` nothing is gated. `saveParts` are
 * the caster's abilities' parts on each target's save (`castSaveParts`), with the
 * spell's own save modifier where the seat switched it on (`spellSaveParts`).
 * `items` is the weapon picked for each holder, by token uuid: a row of a kind that
 * names a weapon opens that holder's entry with it. `allowed` are the token uuids a Judge let in past the gates;
 * the target's `allowed` keeps the reason it was refused for and the `rows` that refused it.
 * @param {{rows: import("./cast-rows.mjs").KeyedRow[], [key: string]: unknown}} from
 */
export async function buildTargets({ tokens, card, rows, save, situational, caster, casterToken = null, randomID, extras = null, saveParts = [], items = {}, allowed = [] }) {
  const targets = {};
  const entries = {};
  const rolls = [];
  const level = card.casterLevel?.value ?? null;
  const opens = (r) => (isModRow(r) ? r.blank !== true : kindOf(r.type) ? rowOpens(r) : r.total != null);
  const open = rows.filter(({ key }) => card.rows[key] && opens(card.rows[key]));
  // A thrown row's entry opens at its throw, so it is listed with the rows that open one only to be marked exempt.
  const entered = rows.filter(({ key, row }) => card.rows[key] && (opens(card.rows[key]) || (rowNeedsThrow(row) && card.rows[key].blank !== true)));
  const hasSelf = rows.some(({ row }) => aimedAtSelf(row));
  // A condition that lasts a number of rounds opens with its count rolled, once for this target's record and shown on the card; a formula the import left blank, or one that will not roll, opens with no count.
  const opened = async (row) => {
    if (!livesKind(row.type) || row.lasts !== "rounds" || awaitsFail(row)) return {};
    const formula = roundsFormulaOf(row);
    const none = { life: { kind: "rounds", count: null, formula } };
    if (!formula) return none;
    try {
      const roll = await new Roll(formula).evaluate();
      const count = roundsCount(roll.total);
      if (count == null) return none;
      rolls.push(roll);
      return { life: { kind: "rounds", count, formula, detail: String(roll.result ?? roll.total) } };
    } catch {
      return none;
    }
  };
  const add = async (key, target, forRow, gates = null, actor = null, pick = null) => {
    targets[key] = target;
    for (const { key: rowKey, row } of entered) {
      if (!forRow(row)) continue;
      const gate = gates?.[rowKey];
      if (gate && !gate.affected) entries[entryId(key, rowKey)] = { state: "exempt", gate: gate.why };
      else if (open.some((o) => o.key === rowKey) && !rowNeedsThrow(row)) entries[entryId(key, rowKey)] = { state: "pending", ...(await opened(row)), ...entryOf(row, actor, pick) };
    }
  };
  // A save is rolled only where it governs an entry this cast opens on the target: a damage, heal, condition or modifier row (`modResisted`) that the target takes, no
  // throw decides, no gate exempts and no `none` effect frees from it. A willing recipient's modifier, the caster's own row, a thrown row and a row that is only a card line (its type opens no entry, or its figure was left unread) call for none.
  const saves = spellSaves(save);
  // What the save resists is read from the spell's rows for the mode and picks, as the relay reads it, so a defense joins the throw the same way on both clients.
  const damage = resistedDamage(rows);
  for (const token of tokens) {
    const { gates, letIn, passed } = gatesOf(token, entered, { extras, level, allowed });
    const resists = ({ row, key }) => (isModRow(row) ? modResisted(row, save) : rowResisted(row, token.actor) && !aimedAtSelf(row) && saveGoverns(row, save)) && gates[key].affected;
    const resisting = saves && (open.some((r) => !rowNeedsThrow(r.row) && resists(r)) || entered.some((r) => savedAfterThrow(r.row) && resists(r)));
    const made = resisting
      ? await rollResist(token.actor, save, situational, { against: caster ? { actor: caster, token: casterToken } : null, bearerToken: token, damage, parts: saveParts, ownRows: ownSaveRows(rows, { level, label: card.spellName, cite: card.cite }), gate: targetGate({ actor: token.actor, extras, level, allowed: letIn }) })
      : { resist: null, roll: null };
    if (made.roll) rolls.push(made.roll);
    await add(newTargetKey(randomID), { ...targetOf(token), resist: made.resist, ...passed }, (row) => !aimedAtSelf(row), gates, token.actor, items?.[token.uuid] ?? null);
  }
  if (hasSelf && caster) await add(newTargetKey(randomID), { uuid: caster.uuid, name: caster.name, self: true, resist: null }, aimedAtSelf, null, caster);
  return { targets, entries, rolls };
}

/**
 * The Actor a summon row's `ref` names, as the live world resolves it: a uuid,
 * else the library's actor carrying the cookbook id, read off the index and
 * loaded alone. Of several documents carrying one id, the seat is offered the
 * one its user observes, as lib's own lookup takes it. Async, since the read is.
 * @param {string} ref
 * @returns {Promise<object|null>}
 */
export const liveResolveRef = (ref) =>
  resolveSummonRef(ref, { fromUuid: (uuid) => fromUuid(uuid), byCookbookId: (_type, id) => creatureByCookbookId(id, { prefer: (doc) => sourceReadable(doc, game.user) }) });

/** The dependencies a cast uses, as the live world gives them; a test supplies its own. */
const liveDeps = () => ({
  ready: (spell) => castReady(spell),
  lookups: worldLookups(),
  read: readWorld,
  targets: (world) => readTargets(world.casterToken),
  declaredTargets: (uuids, world) => declaredSeat(uuids, world.casterToken),
  retarget,
  // A click is answered at once wherever the cast needs no choice; the window is loaded only to be opened.
  ask: async (/** @type {import("./apps/cast-dialog-model.mjs").DialogCtx} */ ctx) => {
    const { askCast } = await import("./cast-click.mjs");
    /** @type {(opened: object, asked: string[] | null) => Promise<object | null>} */
    const open = async (opened, asked) => (await import("./apps/cast-dialog.mjs")).CastDialog.wait(opened, asked);
    return askCast(ctx, { visibility: game.settings.get("core", "messageMode"), open });
  },
  // Whether the seat views a scene a target could stand on.
  stage: () => canvas.ready && (canvas.scene?.tokens.size ?? 0) > 0,
  notify: (level, key, data) => notifyGuidance(level, loc(`notice.${key}`, data ?? {})),
  // A finding a tradition's procedure worded itself.
  notifyText: (level, text) => notifyGuidance(level, text),
  // Does the world still hold this document? (a stored bucket entry is read again where its cast resolves)
  holds: async (uuid) => Boolean(await fromUuid(uuid).catch(() => null)),
  adjustPool: async (actor, tradition, slotKey, amount) => (await import("../classes/casting.mjs")).adjustPool(actor, tradition, slotKey, amount),
  castId: () => newCastId(),
  // The die of a damage row that states none (`spell-die-prompt.mjs`); a cast with no such dependency rolls the row blank.
  askDie: askSpellDie,
  // The locations a caster is linked to, and the opening of a ritual's project at one of them.
  ritualLocations: async (caster) => (await import("./research-project-live.mjs")).locationsOf(caster),
  ritualOpen: async ({ location, spell, caster }) => (await import("./research-project-live.mjs")).openRitual(location, { spell, caster }),
  roll: (formula) => new Roll(formula).evaluateSync().total,
  // A roll that shows its dice: the evaluated roll, which the card's message carries.
  rollDie: async (formula) => new Roll(formula).evaluate(),
  post: postCastCard,
  // The sender of a cast's card: the caster, never whichever token the seat has controlled.
  speaker: (caster) => ChatMessage.getSpeaker({ actor: caster }),
  apply: requestApply,
  record: async (caster, data) => caster.createEmbeddedDocuments("ActiveEffect", [data]),
  endHeld: endCasterHeld,
  castEnds: async (/** @type {Actor} */ caster) => (await import("../lib/status-effects.mjs")).loseRecords(caster, "cast"),
  declare: liveDeclare(),
  // A summoning's creature prompt, the ref's creature, lib's pre-click checks, the seat's clicks and the placement (`lib/summons.mjs`, loaded where a summoning is cast).
  pickSummon: async (caster, o) => (await import("../lib/summons.mjs")).pickSummon(caster, o),
  summonVariant: async (caster, family, o) => (await import("../lib/summons.mjs")).summonVariant(caster, family, o),
  resolveRef: liveResolveRef,
  summonVerdict: async (caster, o) => {
    const lib = await import("../lib/summons.mjs");
    const verdict = await lib.summonVerdict(caster, o);
    return verdict.ok ? verdict : { ...verdict, notice: lib.refusalText(verdict.reason) };
  },
  familyReadable: async (family) => {
    const lib = await import("../lib/summons.mjs");
    return sourceReadable(family, game.user) ? { ok: true } : { ok: false, reason: "unreadable", notice: lib.refusalText("unreadable") };
  },
  pickPlacement: async (caster, o) => (await import("../lib/summons.mjs")).pickPlacement(caster, o),
  // The party the caster marches inside, where a summoning is made as its members (`lib/summons.mjs`, loaded where a summoning is cast).
  joiningParty: async (caster) => (await import("../lib/summons.mjs")).joiningParty(caster),
  summon: async (ctx) => {
    const lib = await import("../lib/summons.mjs");
    if (ctx.joining) {
      const joined = (await lib.joinSummons(ctx.caster, { sourceUuid: ctx.pick.ref, count: ctx.pick.count, spellId: ctx.spell.id, castId: ctx.castId, cast: ctx.cast })) ?? { ok: false, reason: "noGm" };
      lib.announceJoin(joined);
      return joined.ok || joined.reason === "noGm" ? joined : { ...joined, notice: lib.refusalText(joined.reason) };
    }
    const result = (await lib.placeSummons(ctx.caster, { sourceUuid: ctx.pick.ref, count: ctx.positions.length, spellId: ctx.spell.id, positions: ctx.positions, castId: ctx.castId, cast: ctx.cast, rangeFeet: ctx.rangeFeet, calling: ctx.calling, casterToken: ctx.casterToken })) ?? { ok: false, reason: "noGm" };
    lib.announceSummon(result);
    // lib words every refusal but a missing GM; the card says that one itself.
    return result.ok || result.reason === "noGm" ? result : { ...result, notice: lib.refusalText(result.reason) };
  },
  // A seal's door is picked on the scene in view (`lib/door-pick.mjs`), and the seal is written by this seat or the GM's client (`cast-seal-live.mjs`). The words are the cast's own.
  pickDoor: async ({ cite, ...o }) =>
    (await import("../lib/door-pick.mjs")).pickDoor({
      ...o,
      text: {
        banner: sealLoc("pick.banner"),
        tip: sealLoc(cite ? "pick.tip" : "pick.tipBare", { cite }),
        far: sealLoc("pick.far"),
        refused: (reason) => sealLoc(`refused.${reason}`),
      },
    }),
  seal: async (ctx) => (await import("./cast-seal-live.mjs")).writeSeal(ctx.request),
  // One core throw, with the seat's targets narrowed to the token it is for and restored after; a token off the viewed scene is not thrown at.
  throwRow: async (caster, carrier, skipDialog, token = null) => {
    /** @returns {Promise<unknown>} */
    const run = () => caster.makeAttackThrow({ item: carrier, attackType: MAGIC_ATTACK_TYPE, skipDialog });
    if (!token) return run();
    const done = await withOnlyTarget(token, run);
    return done.ok ? done.value : OFF_SCENE;
  },
  // An arcane cast is noted on its scene for Sensing Power (`signature-live.mjs`).
  trace: async (/** @type {Parameters<typeof import("./signature-live.mjs").noteCast>[0]} */ cast) => (await import("./signature-live.mjs")).noteCast(cast),
  now: () => game.time.worldTime,
  isGM: () => game.user.isGM,
  // The seat's own user, whose level on a creature decides whether the Summon band names it.
  user: () => game.user,
  // Is a GM connected to make a Player's creatures?
  gmOnline: () => Boolean(game.users?.activeGM),
});

/**
 * The card's row, as the card keeps it; `count` is a damage or heal row's instance count (`cast-instances.mjs`). `saved` marks a thrown row
 * the target also saves against, and `after` names the thrown row among `rows` this one waits on.
 */
const cardRow = (keyed, rolled, { count = null, rows = [] } = {}) => ({
  type: keyed.row.type,
  key: keyed.key,
  ...(savedAfterThrow(keyed.row) ? { saved: true } : {}),
  ...(throwLeader(rows, keyed.row) ? { after: throwLeader(rows, keyed.row).key } : {}),
  ...(count ? { count } : {}),
  types: Array.from(keyed.row.damage ?? []),
  extraordinary: keyed.row.extraordinary === true,
  formula: rolled.formula ?? "",
  total: rolled.total ?? null,
  detail: rolled.detail ?? "",
  delivery: rowNeedsThrow(keyed.row) ? keyed.row.delivery : "",
  saveEffect: keyed.row.saveEffect ?? "",
  conditions: Array.from(keyed.row.conditions ?? []),
  lasts: keyed.row.lasts ?? "",
  healKind: keyed.row.healKind ?? "",
});

/** The card's row for a modifier or ward row: its figure where it has one, `blank` where the import left it unread. */
const modCardRow = ({ row, key }, part, save) => ({
  type: row.type,
  key,
  on: part?.on ?? (row.type === "ward" ? "ward" : (ROW_ON[row.target] ?? "")),
  types: [],
  extraordinary: false,
  formula: "",
  total: Number.isFinite(part?.value) ? part.value : null,
  detail: "",
  delivery: "",
  saveEffect: "",
  conditions: [],
  lasts: row.lasts ?? "",
  healKind: "",
  blank: !part,
  ...(spellSaves(save) && modResisted(row, save) ? { saved: true } : {}),
  weapon: Boolean(part?.itemId),
  ...(part?.mode === "set" ? { mode: "set" } : {}),
});

/** The weapons an actor carries, as the dialog lists them: each marked where it is magic. */
const weaponsOf = (actor) => [...(actor?.items ?? [])].filter((i) => i.type === "weapon").map((i) => ({ id: i.id, name: i.name, magic: isMagical(i) }));

/**
 * The cast of a ritual spell: the dialog offers the locations the caster is linked to, and the answer opens a research project
 * of kind ritual there (`deps.ritualOpen`). Nothing is spent and no turn is read: the cast is the project, worked at the location.
 * @param {Item} spell
 * @param {{ask: (ctx: object) => Promise<{ritual?: {locationUuid?: string}} | null>, isGM: () => boolean, ritualLocations?: (caster: Actor) => Promise<Array<{uuid: string}>>, ritualOpen: (at: object) => Promise<{ok?: boolean, id?: string, reason?: string} | null>}} deps
 * @param {boolean} board  the press asked for the whole window
 * @returns {Promise<{ok: boolean, reason?: string, ritual?: boolean, projectId?: string, locationUuid?: string}>}
 */
async function castRitual(spell, deps, board) {
  const caster = spell.parent;
  const locations = (await deps.ritualLocations?.(caster)) ?? [];
  const answer = await deps.ask({ spell, caster, board, isGM: deps.isGM(), ritual: { locations, level: spell.system.lvl ?? null } });
  if (!answer) return { ok: false, reason: "cancelled" };
  const location = locations.find((l) => l.uuid === answer.ritual?.locationUuid);
  if (!location) return { ok: false, reason: "noLocation" };
  const made = await deps.ritualOpen({ location, spell, caster });
  return made?.ok ? { ok: true, ritual: true, projectId: made.id, locationUuid: location.uuid } : { ok: false, reason: made?.reason ?? "ritual" };
}

/**
 * What the cast window reads of the press and of the spell's saved changes: whether the whole window was asked for,
 * what the spell keeps on the level worked out now, and, for a seat that owns the spell, the way to keep more. A
 * finished ritual project's cast reads and keeps none.
 * @param {Item} spell
 * @param {{board: boolean, fromProject: boolean, level: number | null}} cast
 */
function keptBoard(spell, { board, fromProject, level }) {
  if (fromProject) return { board, project: true, saved: null };
  const held = /** @type {Parameters<typeof savedState>[0]} */ (/** @type {unknown} */ (savedEntry(spell, CAST_EDIT)));
  return { board, saved: savedState(held, level), ...(spell.isOwner ? { keep: (/** @type {Record<string, unknown> | null} */ entry) => keepEntry(spell, CAST_EDIT, entry) } : {}) };
}

/**
 * The cast of one spell with rows. Asks, then refuses or spends, rolls,
 * posts and applies. `spend()` runs once and only after the dialog confirms
 * and the verdicts allow it, before any dice.
 *
 * @param {Item} spell
 * @param {() => Promise<boolean>} spend  the seam's once-only door to the system's cast
 * @param {object} [deps]  see `liveDeps`
 * @param {{skipDialog?: boolean, fromProject?: boolean, onCaster?: boolean, event?: Event}} [options]  the cast's options from the seam; `event` is the press, whose right click asks for the board (`asksBoard`); `fromProject` resolves the effect of a ritual a finished project cast (`castFromProject`): the ritual is not claimed again, and the cast takes no slot, reads no turn and leaves no declaration; `onCaster` aims the cast at the caster alone, whatever the seat targets
 * @returns {Promise<{ok: boolean, reason?: string, castId?: string, messageId?: string}>}
 */
export async function castSpellRun(spell, spend, deps = liveDeps(), options = {}) {
  const caster = spell.parent;
  const board = asksBoard(options.event) && mayEditThrows(deps.user?.() ?? { isGM: deps.isGM() });
  await deps.ready?.(spell);
  const extras = flagOf(spell);
  const save = saveOf(spell, deps.lookups);
  // A ritual is not cast from a slot or a turn: its dialog names a location and the cast opens a project there.
  const fromProject = options.fromProject === true;
  // A magic item's power (`item-spell.mjs`), which spends the item; one read aloud as a scroll is is a cast in every other way.
  const power = powerOfSpell(spell);
  const castsSpell = !power || castsAsSpell(power);
  if (extras.ritual === true && !fromProject) return castRitual(spell, deps, board);
  const { rows: all } = rowsOf(spell, deps.lookups);
  // The tradition the seat pressed the cast under, where it named one (`options.tradition`).
  const read = await deps.read(spell, options);
  let world = fromProject || power ? slotless(read, power) : read;
  const gearNote = fromProject ? null : gearIn(read);
  // The seat's targets are read apart from the world: the dialog is a bucket the seat fills and empties, and the cast reads them again once it is answered.
  const readSeat = () => (options.onCaster === true ? casterSeat(caster, world.casterToken) : deps.targets?.(world)) ?? { tokens: world.tokens ?? [], gaps: world.gaps ?? {} };
  let seat = readSeat();
  const isGM = deps.isGM();
  const modeKeys = formsOf(all, power, world);
  // The invocation level a form of the spell is cast at (`cast-level.mjs`). It is asked where the tradition has a cap or a row or figure reads the scale, judged on the raw rows of the form: with no level set a gate drops the rows that bound it and a flatten blanks the figures, so the kept ones show no sign of it. `inv` is the level the seat holds, a number or what a field of it types.
  const levelFor = (mode, inv) => {
    const ctx = { cap: world.cap ?? null, reads: castReadsInvocation(spell, deps.lookups, all.filter((row) => Boolean(row.reversed) === (mode === CAST_MODES.reversed))) };
    return { ...invocationLevel(ctx, { invocationLevel: inv }), reads: ctx.reads, offered: invocationOffered(ctx), ladder: world.ladder ?? null, classLevel: world.level?.classLevel ?? null };
  };
  const atFor = (mode, inv) => ({ invocationLevel: levelFor(mode, inv).value });
  const groupsFor = (mode, inv) => pickGroups(all, mode, atFor(mode, inv));
  // Where the cast falls in a fight at its turn, apart from how long it takes, and the declaration it resolves.
  const turnMoment = castMoment({ combat: world.combat, combatant: world.combatant });
  const declaration = declarationOf(world.declarations ?? [], { spellUuid: spell.uuid, combatId: world.combat?.id ?? null, prepareSpell: world.prepareSpell === true });
  const resolving = turnMoment === MOMENT.resolve && Boolean(declaration.valid);
  // A declaration stored with a tradition is read through it again; a record without one resolves under the tradition the world gave.
  const declaredThrough = resolving ? (declaration.valid.pending?.tradition ?? null) : null;

  if (declaredThrough && declaredThrough !== world.tradition?.key) world = await deps.read(spell, { ...options, tradition: declaredThrough });
  // A declaration being resolved answers for itself (below), invocation level included, and the context starts from it.
  const declared = resolving ? answerFromPending(declaration.valid.pending) : null;
  // A stored bucket entry whose document the world no longer holds is dropped without a word: the strip on a lost item (`cast-declare.mjs`) takes most, and what it missed is dropped here. The bucket's own verdicts judge what is left.
  if (declared && BUCKETS_KEY in declared.procedure) declared.procedure = { ...declared.procedure, [BUCKETS_KEY]: await withoutMissing(declared.procedure, deps.holds) };
  const startInv = declared?.invocationLevel ?? power?.invocationLevel;
  const figuresAt = (mode, inv) => castFiguresOf(spell, deps.lookups, atFor(mode, inv));
  const figures = figuresAt(modeKeys[0], startInv);
  // The caster's abilities that apply to this spell: they add to the caster level, the targets' saves and the damage, never to the slots or the uses.
  const abilitiesIn = new Map(modeKeys.map((form) => [form, castAbilitiesOf(caster, spell, deps.lookups, form)]));
  const levelIn = (/** @type {CastForm} */ form, typed) => castAbilityLevel(casterLevel({ ...world.level, override: typed }), abilitiesIn.get(form).casterLevel);
  const known = levelIn(modeKeys[0]);
  // The tradition's procedure (`cast-procedure.mjs`), where it has one, and what a ctx of it reads. Its answer is held apart from the rows' choices.
  const procedure = procedureFor({ source: "spell", tradition: world.tradition ?? null });
  const procedureKind = procedure ? world.tradition.kind : null;
  const spellTime = castTimeOf(spell, deps.lookups);
  const procCtx = (inv, levelValue, at) => ({
    actor: caster,
    spell,
    tradition: world.tradition ?? null,
    classItem: world.classItem ?? null,
    invocationLevel: inv ?? null,
    casterLevel: levelValue ?? null,
    moment: at,
    combat: world.combat ?? null,
    source: "spell",
    roll: deps.roll,
    now: deps.now,
    // A bucket's rows are read from the documents its stored uuids name, synchronously (a stored declaration is judged at its turn with no dialog).
    resolve: (uuid) => deps.lookups?.fromUuidSync?.(uuid) ?? null,
  });
  // The procedure's answer as the dialog holds it (`raw`), coerced to its fields. A cast with no procedure has none.
  const procViewAt = (mode, inv, levelValue, praw, at = turnMoment) => procedureView(procedure, procCtx(levelFor(mode, inv).value, levelValue, at), praw);
  // Whether the seat's answer puts the spell away instead of casting it: such a cast opens no row, so it asks for no target, creature or door.
  const storesAt = (mode, inv, levelValue, praw, at = turnMoment) => procedureStores(procedure, procCtx(levelFor(mode, inv).value, levelValue, at), procViewAt(mode, inv, levelValue, praw, at)?.answer ?? {});
  // How long the cast takes: the procedure's time, else the spell's.
  const timeAt = (mode, inv, levelValue, praw) => {
    const view = procViewAt(mode, inv, levelValue, praw);
    return procedureTime(procedure, procCtx(levelFor(mode, inv).value, levelValue, turnMoment), view?.answer ?? {}, spellTime);
  };
  // Where the cast falls, given how long it takes: a stored declaration resolves as it was declared, and any other cast over a round is `long`.
  // The Judge's Cast now (`answer.castNow`): set once the answer is in, read only from a GM seat (a Player's answer carrying it is ignored; the severity follows the seat's role, as `castVerdicts` reads `isGM`, and no permission is added). It takes the moment a begun fight holds as `declare` to `free`, so the cast is judged, spent and posted exactly as one no fight holds; every other moment stays.
  let castNow = false;
  const momentAt = (mode, inv, levelValue, praw) => {
    if (resolving) return MOMENT.resolve;
    const at = castMoment({ combat: world.combat, combatant: world.combatant, castingTime: timeAt(mode, inv, levelValue, praw) });
    return castNow && at === MOMENT.declare ? MOMENT.free : at;
  };
  let moment = momentAt(modeKeys[0], startInv, known.value, declared?.procedure);
  // What the range and the target count say of the targeted tokens at a caster level, for the rows the picks keep: a cast whose rows open no entry measures no target.
  const reachAt = (levelValue, inv = startInv, mode = modeKeys[0], picks = {}) =>
    castReach({ figures: figuresAt(mode, inv), level: levelValue, invocation: levelFor(mode, inv).value, tokens: seat.tokens, gaps: seat.gaps, takes: takesTargets(rowsForMode(all, mode, picks, atFor(mode, inv))) });
  // Each thrown row's instance count at a caster level, and how many throws the seat's split assigns it (the default split assigns the count). A split is typed by token uuid.
  const instancesFor = (mode, picks, levelValue, typed = null, inv = startInv) => {
    const counts = {};
    const assigned = {};
    const here = new Set(seat.tokens.map((t) => t.uuid));
    for (const { row, key } of rowsForMode(all, mode, picks, atFor(mode, inv))) {
      if (!rowNeedsThrow(row)) continue;
      counts[key] = instanceCount(row, levelValue).value;
      const split = counts[key] > 1 && typed?.[key] ? wholeSplit(typed[key]) : null;
      // A typed split counts only the targets the seat has.
      assigned[key] = split ? assignedOf(Object.fromEntries(Object.entries(split).filter(([uuid]) => here.has(uuid)))) : (counts[key] ?? 0);
    }
    return { counts, assigned };
  };
  const verdictsFor = (mode, picks, levelValue, typed = null, inv = startInv, praw = declared?.procedure ?? {}, summon = null) => {
    const stored = storesAt(mode, inv, levelValue, praw);
    const reach = stored ? {} : reachAt(levelValue, inv, mode, picks);
    const { value, cap, reads } = levelFor(mode, inv);
    const at = momentAt(mode, inv, levelValue, praw);
    const view = procViewAt(mode, inv, levelValue, praw, at);
    return castVerdicts({
      capacity: world.capacity,
      offList: world.offList === true,
      bookOnly: world.bookOnly === true,
      targets: seat.tokens,
      rows: stored ? [] : rowsForMode(all, mode, picks, atFor(mode, inv)),
      statuses: world.statuses,
      isGM,
      held: world.held === true,
      moment: at,
      declaration,
      range: reach.range,
      count: reach.count,
      pool: reach.pool,
      instances: instancesFor(mode, picks, levelValue, typed, inv),
      invocation: { value, cap, reads },
      procedure: view ? [...procedureVerdicts(procedure, procCtx(value, levelValue, at), view.answer), ...view.findings] : [],
      summon: stored ? null : summon,
      act: castsSpell ? "cast" : "attack",
      gear: gearNote,
      form: resolving ? null : formNote(spell, world, mode),
    });
  };
  // The thrown rows whose count is above one and that several targets could share: the dialog offers a split of each, one figure per target, by token uuid.
  const splitsFor = (mode, inv = startInv) =>
    seat.tokens.length < 2
      ? []
      : rowsOfMode(all, mode, atFor(mode, inv)).flatMap(({ row, key }) => {
          if (!rowNeedsThrow(row)) return [];
          const count = instanceCount(row, known.value);
          return count.value > 1 ? [{ key, row, count, pick: String(row.pick ?? "").trim(), option: optionTokenOf(row, key), split: allocate(count.value, seat.tokens.map((t) => t.uuid)) }] : [];
        });
  // One targeted token can bear a weapon buff.
  const bearerOf = () => (seat.tokens.length === 1 ? seat.tokens[0] : null);
  // A declaration being resolved answers for itself, on the targets it declared: they are found again by uuid, are the seat's targets from here on (the canvas shows them) and are not read from the user's targets again unless the dialog opens. A record written before targets were stored reads the seat's targets as they stand.
  let gone = [];
  if (declared?.targets) {
    const found = deps.declaredTargets ? await deps.declaredTargets(declared.targets, world) : { tokens: (world.tokens ?? []).filter((t) => declared.targets.includes(t.uuid)), gaps: world.gaps ?? {}, gone: declared.targets.filter((u) => (world.tokens ?? []).every((t) => !(t.uuid === u))) };
    seat = { tokens: found.tokens, gaps: found.gaps ?? {} };
    gone = found.gone ?? [];
    await deps.retarget?.(seat.tokens);
  }
  // The dialog opens only where a declared target is gone or its stored weapon is not one of the one target's.
  const itemsFit = !declared || !needsBearer(rowsForMode(all, declared?.mode, declared?.picks ?? {}, atFor(declared?.mode, declared?.invocationLevel))) || bearerOf()?.actor?.items?.get?.(declared?.items?.[bearerOf().uuid])?.type === "weapon";
  const storedFits = Boolean(declared) && !gone.length && itemsFit;
  if (declared && !storedFits) {
    const why = gone.length ? "resolveGone" : "resolveItem";
    deps.notify(gone.length ? "warn" : "info", why, { name: caster.name, n: gone.length });
  }
  const gateExtras = (inv = startInv) => castGateExtrasOf(spell, deps.lookups, atFor(modeKeys[0], inv));
  // A summoning's creatures: its rows' own, each resolved once. The dialog's Summon band offers them and answers one; with none, it answers the creature dropped on it.
  const summoning = isSummonSpell(spell);
  const summonRows = summoning ? summonRowsOf(spell, deps.lookups) : [];
  // No shelf list is offered: a spell whose rows name no creature takes one dropped on the Summon band.
  const offer = summoning ? await summonOffer(summonRows, { resolveRef: deps.resolveRef, user: deps.user?.() ?? { isGM: deps.isGM() } }) : null;
  // What the spell summons at an invocation level and under the caster's picks: null where its summoning rows all stand elsewhere, else the count an open band opens on.
  const summonWhere = (inv, picks) => {
    const here = summonRowsAt(summonRows, { invocationLevel: inv, picks });
    if (summonRows.length && !here.length) return null;
    const row = here.find((r) => !r.ref) ?? null;
    return { open: !offer.creatures.length ? { amount: row ? (summonCeiling(row) ?? row.amount) : 0 } : null };
  };
  // A Player's creatures are made by the GM's client: with none connected the placement would be refused after the spend. A Judge's own seat needs no relay.
  const gmMissing = () => !deps.isGM() && Boolean(deps.gmOnline) && !deps.gmOnline();
  const noGm = () => ({ reason: "noGm", notice: loc("notice.summonNoGm") });
  // The refusal lib gives a request for a creature its user cannot open, read before the press for a pick the band flags `opens: false`; a Judge's seat opens every creature.
  const unreadable = () => ({ reason: "unreadable", notice: game.i18n.localize("ACKS-LIB.summons.refused.unreadable") });
  // The pick as the band holds it, weighed at the level and invocation level the seat holds, for the dialog's footer: the reading the confirm takes, less lib's own checks (they wait for the click), but for the one that says the seat cannot open the creature.
  // The party the caster marches inside where a cast now would make the creatures its members, none where it would place tokens (a declaring places nothing, and a party in a fight does not join). Read when the dialog opens and read again on its answer, which decides the branch.
  const joiningNow = async () => (summoning && moment !== MOMENT.declare ? ((await deps.joiningParty?.(caster)) ?? null) : null);
  let joining = await joiningNow();
  const summonAt = (picked, { mode: form, level: levelValue, inv, picks = null, declaring = false }) => ({
    ...judgeSummon(summonRows, picked, { source: picked.source ?? null, level: levelValue, at: { invocationLevel: inv, picks }, refused: !deps.isGM() && picked.opens !== true ? unreadable() : !declaring && gmMissing() ? noGm() : null }),
    range: joining ? null : (rangeFeet(figuresAt(form ?? modeKeys[0], inv).range, levelValue)?.value ?? null),
  });
  const opening = keptBoard(spell, { board, fromProject, level: known.value });
  const askContext = () => ({
    spell,
    caster,
    ...opening,
    ...(deps.stage ? { stage: deps.stage() } : {}),
    moment,
    // The fight that holds the caster, named as a declaration made now would name it (its scene, and this round); null with no fight.
    fight: world.combat ? declaredFightOf({ combatId: world.combat.id, declaredRound: world.combat.round }, { combatOf: () => world.combat }) : null,
    // A summoning's creatures and the judge of a pick; null where the cast summons nothing.
    // `party` is the party the creatures would join (its id and name), null where they are placed.
    summon: summoning ? { creatures: offer.creatures, ...summonWhere(null, null), where: summonWhere, at: summonAt, party: joining ? { id: joining.id, name: joining.name } : null } : null,
    // Where the cast falls with the seat's own answer (the procedure's casting time can lengthen it past a round).
    momentAt: (mode, levelValue, praw, inv = startInv) => momentAt(mode ?? modeKeys[0], inv, levelValue ?? known.value, praw ?? declared?.procedure ?? {}),
    // The tradition's procedure as the dialog draws it: its fields, the answer they make and its band, read against the seat's answer so far (and the invocation level it holds); null where the tradition has none.
    procedure: procedure ? { kind: procedureKind, label: procedure.label ?? null, traditionLabel: world.tradition?.label ?? "", at: (mode, praw, levelValue, inv = startInv) => procViewAt(mode ?? modeKeys[0], inv, levelValue ?? known.value, praw ?? declared?.procedure ?? {}, momentAt(mode ?? modeKeys[0], inv, levelValue ?? known.value, praw ?? declared?.procedure ?? {})) } : null,
    // The band's heading where the tradition has no procedure of its own to name it.
    traditionLabel: world.tradition?.label ?? "",
    // The class's lists the caster holds the spell for, and which one the cast goes through. A declared cast keeps its own.
    payLists: payListsOf(world.classItem, spell, declared ? null : world.tradition),
    modes: modeKeys,
    rows: all,
    groups: Object.fromEntries(modeKeys.map((m) => [m, groupsFor(m, startInv)])),
    // The same at the invocation level the seat holds.
    groupsAt: (mode, inv = startInv) => groupsFor(mode ?? modeKeys[0], inv),
    instancesAt: (mode, inv = startInv) => splitsFor(mode ?? modeKeys[0], inv),
    // The invocation level as a figure the seat holds reads (`levelFor`): its value, source, cap, ladder and whether it is offered.
    invocationAt: (mode, inv) => levelFor(mode ?? modeKeys[0], inv),
    resolve: (uuid) => deps.lookups?.fromUuidSync?.(uuid) ?? null,
    level: known,
    // The invocation level, per form: the cap the tradition gives, whether a row or figure reads the scale, whether it is asked, and the level it stands at (a declaration's, else none).
    invocation: Object.fromEntries(modeKeys.map((m) => [m, levelFor(m, startInv)])),
    // `levelNeeded` reads the rows themselves, not the keyed pairs.
    // A dispelling throws with the caster's level against the spell's.
    levelNeeded: [CAST_MODES.normal, CAST_MODES.reversed].some((m) => {
      const kept = rowsForMode(all, m, {}, atFor(m, startInv));
      return rollsDispel(kept) || levelNeeded({ ...extras, save, ...figures }, kept.map(({ row }) => row));
    }),
    // Each targeted holder's weapons, and the one a pick starts on (the equipped weapon, else the first).
    holders: seat.tokens.map((t) => ({ uuid: t.uuid, weapons: weaponsOf(t.actor), sure: oneInHand(t.actor), pick: pickWeapon(t.actor)?.id ?? "" })),
    needsWeapon: Object.fromEntries(modeKeys.map((m) => [m, needsBearer(rowsForMode(all, m, {}, atFor(m, startInv)))])),
    targets: seat.tokens.map(bucketOf),
    gaps: seat.gaps,
    saves: spellSaves(save),
    // The spell's own modifier on the save, as imported (a level value), and the caster's abilities' parts on it.
    saveModifier: save?.modifier ?? null,
    saveParts: Object.fromEntries(modeKeys.map((m) => [m, castSaveParts(abilitiesIn.get(m))])),
    capacity: world.capacity,
    verdicts: Object.fromEntries(modeKeys.map((m) => [m, verdictsFor(m, {}, known.value)])),
    // Per form, the thrown rows a seat with several targets may split, each with its count and the default split by target.
    instances: Object.fromEntries(modeKeys.map((m) => [m, splitsFor(m)])),
    rangeUnmeasured: moment !== MOMENT.declare && reachAt(known.value).range.unmeasured,
    cite: figures.cite || extras.cite || "",
    isGM,
    // What the dialog asks again as the seat types or changes its bucket.
    levelAt: (typed, form = modeKeys[0]) => levelIn(form, typed),
    verdictsAt: verdictsFor,
    reachAt,
    // What leaves each target out of the cast, by token uuid (`castGate`): the spell's own gates and those of the rows that take targets.
    gatesAt: (levelValue, inv = startInv, mode = modeKeys[0], picks = {}) => {
      const rows = rowsForMode(all, mode, picks, atFor(mode, inv)).filter((keyed) => takesTargets([keyed])).map(({ row }) => row);
      return castGatesOf(seat.tokens, { extras: gateExtras(inv), rows, level: levelValue });
    },
    // The spell's own save rows a target's throw cannot yet decide, by token uuid (`saveSpec`'s pending).
    pendingAt: (mode, picks, levelValue, inv = startInv) => {
      const ownRows = ownSaveRows(rowsForMode(all, mode, picks, atFor(mode, inv)), { level: levelValue, label: spell.name, cite: extras.cite ?? "" });
      if (!ownRows.length || !save?.category) return {};
      return Object.fromEntries(seat.tokens.map((t) => [t.uuid, (saveSpec(t.actor, save.category, { ownRows, bearerToken: t, against: caster ? { actor: caster, token: world.casterToken ?? null } : null }).pending ?? []).filter((q) => q.when !== "defense").map((q) => q.label)]));
    },
    // The bucket was changed in the dialog: read the seat's targets again.
    refresh: () => {
      seat = readSeat();
      return askContext();
    },
    // A declaration that no longer fits reopens on what the seat declared, less what is gone.
    ...(declared ? { initial: declared } : {}),
  });
  let answer = storedFits ? declared : await deps.ask(askContext());
  if (!answer) return { ok: false, reason: "cancelled" };
  // Another list was picked to pay: everything the cast reads of its caster is read again through it.
  if (answer.payList) return castSpellRun(spell, spend, deps, { ...options, tradition: answer.payList });
  castNow = isGM && answer.castNow === true;
  // What the seat's answer names is held to the world as the stored one is: a missing document is dropped.
  if (answer.procedure && BUCKETS_KEY in answer.procedure) answer = { ...answer, procedure: { ...answer.procedure, [BUCKETS_KEY]: await withoutMissing(answer.procedure, deps.holds) } };
  // The bucket may have changed while the dialog was open, and a cast reads the seat's targets as they stand now. A declaration that fits keeps the seat it declared.

  if (!storedFits) seat = readSeat();

  const mode = formOffered(modeKeys, answer.mode);
  const stored = storesAt(mode, answer.invocationLevel, casterLevel({ ...world.level, override: answer.casterLevel }).value, answer.procedure);
  // A summoning's pick: the answer's own, else the declaration's, else the shelf prompt. A cancel ends the cast with nothing spent.
  let pick = null;
  if (summoning && !stored && summonWhere(answer.invocationLevel, answer.picks)) {
    pick = ANSWER_FIELDS.summon(answer.summon ?? declared?.summon);
    if (!pick) {
      const chosen = await deps.pickSummon?.(caster, { spell, options: summonRows, resolveRef: deps.resolveRef });
      pick = ANSWER_FIELDS.summon(chosen ? { ref: chosen.sourceUuid, count: chosen.count } : null);
    }
    if (!pick) return { ok: false, reason: "cancelled" };
    answer = { ...answer, summon: pick };
  }
  // The pick weighed: its count against the ceiling the rows state at this caster level, whether the creature is called from where it stands, and the refusal lib gives a request before any click (a declaring is asked too, so a creature the seat cannot observe is refused before the spend; only a declaring's canvas and pause reasons are dropped). The creature's name is the card's.
  const summonJudged = async ({ pick: picked, level: casterLvl, at: invAt, declaring, joins = false }) => {
    const source = (await deps.resolveRef?.(picked.ref)) ?? null;
    // A declared family is made one creature at its turn, so no creature exists yet for lib to weigh: the seat's own level on the family is asked instead, as the relay asks it at the turn.
    const familyDeclared = declaring && source?.type === TEMPLATE_TYPE;
    let asked = { ok: true };
    if (familyDeclared) asked = (await deps.familyReadable?.(source)) ?? asked;
    else if (deps.summonVerdict) asked = await deps.summonVerdict(caster, { sourceUuid: picked.ref, count: picked.count, spellId: spell.id });
    // A declaring places nothing, so a canvas that is not ready or a paused game does not stop it; every other refusal does, before the slot is spent.
    if (declaring && (asked?.reason === "noCanvas" || asked?.reason === "paused")) asked = { ok: true };
    // A join makes no token, so a canvas that is not ready does not stop it; a paused game and a missing GM still do.
    if (joins && asked?.reason === "noCanvas") asked = { ok: true };
    if (asked?.ok !== false && !declaring && gmMissing()) asked = { ok: false, ...noGm() };
    const refused = asked?.ok === false ? { reason: asked.reason, notice: asked.notice || asked.reason } : null;
    // A conjured creature serves while its caster holds the cast, so the cast is held (`heldByConjuration`).
    return { ...judgeSummon(summonRows, picked, { source, level: casterLvl, at: invAt, refused }), conjuration: summonIsConjuration(summonRows, { source, sourceRef: picked.ref }), roll: summonRoll(summonRows, { source, sourceRef: picked.ref }, invAt), sourceUuid: String(source?.uuid ?? picked.ref), name: String(source?.name ?? offer.creatures.find((c) => c.value === picked.ref)?.name ?? "").trim() };
  };

  // The rows are kept at the invocation level the answer holds, and the figures the gates read are taken at it.
  const invocation = levelFor(mode, answer.invocationLevel);
  const at = { invocationLevel: invocation.value };
  const kept = stored ? [] : rowsForMode(all, mode, answer.picks, at);
  const abilities = abilitiesIn.get(mode);
  const level = levelIn(mode, answer.casterLevel);
  // The save modifier counts only where a save is made and the import read a figure for it at this level.
  const saveMod = answer.saveMod === true && spellSaves(save) && saveModifierOf(save, level.value) != null;
  // The level the answer resolved to, never the declaration's default: a null stays null, so the verdicts and the kept rows read one level.
  // Where the cast falls given the final answer: the procedure's casting time is read from it.
  moment = momentAt(mode, invocation.value, level.value, answer.procedure);
  // A family picked for a cast that places now is made one creature first: the seat picks its variant and the client that may create actors makes it. A declaring keeps the family, made at its turn; a closed variant dialog ends the cast with nothing spent.
  if (pick && moment !== MOMENT.declare && deps.summonVariant) {
    const family = (await deps.resolveRef?.(pick.ref)) ?? null;
    if (family?.type === TEMPLATE_TYPE) {
      const made = await deps.summonVariant(caster, family, { spellId: spell.id, refs: summonRows.map((row) => row.ref) });
      if (!made) return { ok: false, reason: "cancelled" };
      pick = { ...pick, ref: made.uuid };
      answer = { ...answer, summon: pick };
    }
  }
  const procedureAnswer = procViewAt(mode, invocation.value, level.value, answer.procedure, moment)?.answer ?? {};
  // A summoning's creature and count, judged on the final answer: the ceiling at this caster level, and lib's own refusal before any click. Nothing is placed in a declaring, so its click waits for the turn.
  // The branch follows the party as it stands now: it may have entered a fight, or the caster stepped out of it, while the dialog stood open.
  joining = await joiningNow();
  const summon = pick ? await summonJudged({ pick, level: level.value, at: { ...at, picks: answer.picks }, declaring: moment === MOMENT.declare, joins: Boolean(joining) }) : null;
  const verdicts = verdictsFor(mode, answer.picks, level.value, answer.allocation, invocation.value, answer.procedure, summon);
  const stop = verdicts.find((v) => v.severity === "block");
  const detail = (v) => ({ name: caster.name, names: (v.out ?? []).map((t) => t.name).join(", "), max: v.max ?? "", over: v.over ?? "" });
  // A finding a procedure worded itself is told in its own words (a Judge's warning in the Judge's wording where it has one); every other has a key of the cast's own.
  const tell = (v, prefix) => {
    const words = (v.severity === "warn" && v.warn) || v.notice;
    return words ? (deps.notifyText ?? ((level, text) => notifyGuidance(level, text)))("warn", words) : deps.notify("warn", `${prefix}.${v.key}`, detail(v));
  };
  if (blocked(verdicts)) {
    tell(stop, "blocked");
    return { ok: false, reason: stop.key };
  }
  for (const v of verdicts) tell(v, "verdict");

  // How many come is rolled before the clicks, so the seat clicks for the creatures it gets. A smaller count the seat typed stands, and so does one a Judge typed past the most the dice give.
  let called = null;
  if (summon?.roll && moment !== MOMENT.declare) {
    called = await deps.rollDie(summon.roll);
    const asked = pick.count;
    if (summon.ceiling === null || asked <= summon.ceiling) pick = { ...pick, count: Math.min(asked, Math.max(1, called.total)) };
  }

  // A summoning's clicks come before the spend and make nothing: a cancel costs the cast nothing, and a declared summons clicks at its turn, where a cancel leaves the declaration standing. A declaring places nothing, so it clicks nothing. The range is the spell's figure in feet, a number or none.
  let positions = null;
  let rangeLimit = null;
  if (summon && moment !== MOMENT.declare && !joining) {
    rangeLimit = rangeFeet(figuresAt(mode, invocation.value).range, level.value)?.value ?? null;
    const picked = await deps.pickPlacement?.(caster, { sourceUuid: pick.ref, count: pick.count, spellId: spell.id, rangeFeet: rangeLimit, calling: summon.calling, casterToken: world.casterToken ?? null });
    if (!picked?.positions?.length) return { ok: false, reason: "cancelled" };
    positions = picked.positions;
  }

  // A seal's door is picked at the same point, on the same terms: a cancel spends nothing, a declaring asks nothing, and no pick (Enter, or a seat with no scene to pick on) goes on with the spell's own record and line. An absent `pickDoor` is no pick. The range is the spell's figure at this cast, a number or none.
  let sealPick = null;
  let sealRange = null;
  if (moment !== MOMENT.declare && deps.pickDoor && kept.some(({ row }) => row.type === SEAL_ROW_TYPE)) {
    // A Player's seal is written by the GM's client, so with none connected it is refused here, before the pick and the spend, as a summons is.
    if (gmMissing()) {
      deps.notify("warn", "sealNoGm");
      return { ok: false, reason: "noGm" };
    }
    sealRange = rangeFeet(figuresAt(mode, invocation.value).range, level.value)?.value ?? null;
    const door = await deps.pickDoor({ caster, casterToken: world.casterToken ?? null, rangeFeet: sealRange, isGM, cite: extras.cite ?? "" });
    if (door === null) return { ok: false, reason: "cancelled" };
    if (door?.wallId && door?.sceneId) sealPick = door;
  }

  // A declaration being resolved was spent at its declaring, and a cast from a project at the project.
  if (!resolving && !fromProject) {
    await spend();
    if (spendsFromPool(world.capacity)) await deps.adjustPool(caster, world.capacity.tradition, world.capacity.slotKey, spentBy(world.capacity));
  }
  // The cast, or the declaring of it, ends what the caster holds by concentration, before any record of this cast.
  try {
    // An item used in lieu of attacking ends it only where its own effect is held by concentration.
    if (castsSpell || String(durationShapeOf(spell, deps.lookups, mode)?.shape).startsWith("concentration")) await deps.endHeld?.(caster);
  } catch (error) {
    console.error(`${MODULE_ID} | the caster's concentration could not be ended by a cast`, error);
  }
  if (resolving) await deps.declare?.finish({ caster, record: declaration.valid, combat: world.combat, combatant: world.combatant });
  else if (moment === MOMENT.resolve && declaration.lost) await deps.declare?.finish({ caster, record: declaration.lost, combat: world.combat, combatant: world.combatant });
  // A Cast now leaves the fight's own state alone: a spell the Judge declared by hand on the combatant stays declared.
  else if (declaration.hand && !castNow) await deps.declare?.clearHand({ combat: world.combat, combatant: world.combatant });
  if (moment === MOMENT.declare) {
    const made = await deps.declare?.declare({ caster, spell, answer: { ...answer, targets: seat.tokens.map((t) => t.uuid), procedureKind, tradition: typeof options.tradition === "string" && options.tradition ? (world.tradition?.key ?? null) : null }, combat: world.combat, combatant: world.combatant });
    return { ok: true, declared: true, castId: made?.castId };
  }

  // A cast ends what its caster bears until it casts, before this cast writes a record of its own; a declaring ends none.
  if (castsSpell) await deps.castEnds?.(caster);
  const castId = deps.castId();
  // The cast's time, for its card: named where it runs over a round and wherever the tradition's own time stood in place of the spell's.
  const standing = timeAt(mode, invocation.value, level.value, answer.procedure);
  const longTime = standing && (moment === MOMENT.long || standing !== spellTime) ? standing : null;
  const changed = changedLines({ answer, saved: opening.saved, level: { worked: known.value, cast: level.value }, loc });
  const card = {
    castId,
    spellUuid: spell.uuid,
    spellName: spell.name,
    casterUuid: caster.uuid,
    casterName: caster.name,
    mode,
    picks: answer.picks ?? {},
    // A cast longer than a round, or one whose time its tradition's procedure set, names its time and whose time it is.
    ...(longTime ? { castingTime: { value: longTime.value ?? null, unit: longTime.unit ?? "", source: longTime === spellTime ? "spell" : "procedure" } } : {}),
    // The level with the abilities' deltas on it, and the parts that made it: the relay trusts this value.
    casterLevel: { value: level.value, source: level.source, base: level.base, parts: level.parts, listed: level.listed },
    // The invocation level the rows were read at, and where it came from (a figure chosen under the tradition's cap, or set by hand); the relay and every press read the card's spell again at it (`castAt`).
    ...(invocation.value !== null ? { invocationLevel: invocation.value, invocation: { source: invocation.source, cap: invocation.cap } } : {}),
    ...(abilities.save.length || abilities.damage.length ? { abilities: { save: abilities.save, damage: abilities.damage } } : {}),
    save: { category: save?.category ?? "", effect: save?.effect ?? "", kind: save?.kind ?? "" },
    ...(rollsDispel(kept) && figureOf(answer.amount) !== 0 ? { throwBy: figureOf(answer.amount) } : {}),
    situational: Number.isFinite(Number(answer.situational)) && answer.situational !== "" ? Number(answer.situational) : null,
    // The spell's own save modifier the seat switched on for every target; the figure is read again from the spell at the card's caster level wherever the card is read.
    ...(saveMod ? { saveMod: true } : {}),
    ...(changed.length ? { changed } : {}),
    cite: extras.cite ?? "",
    duration: heldByConjuration(castDurationOf(spell, deps.lookups, level.value, deps.roll, mode), summon?.conjuration === true),
    casterTokenUuid: world.casterToken?.uuid ?? null,
    rows: {},
    order: [],
    targets: {},
    entries: {},
    // A thrown row's throws by target key: `{[rowKey]: {[targetKey]: throws}}`.
    allocation: {},
    lines: [gearNote, formNote(spell, world, mode)].flatMap((note) => note?.notice ?? []),
  };
  // The weapon a buff is cast on: the one the seat picked for the one targeted holder, where the rows wait on a weapon and the weapon is one of its own.
  const bearerToken = bearerOf();
  const picked = bearerToken && needsBearer(kept) ? bearerToken.actor?.items?.get?.(answer.items?.[bearerToken.uuid]) : null;
  const weapon = picked?.type === "weapon" ? picked : null;
  const made = modParts(kept, { level: level.value, itemId: weapon?.id ?? null, save: card.save, kind: answer.pickKind ?? null });
  // The creature kind the `pickKind` rows were narrowed to is stored on the card, which the relay reads: the seat's pick where one of the rows authored it, else the first authored kind stands and the card says so.
  if (made.kind) {
    const key = made.kind.authored.includes(answer.pickKind) ? answer.pickKind : made.kind.key;
    card.pickKind = { key, defaulted: key !== answer.pickKind };
  }
  const rolls = called ? [called] : [];
  const hushed = castsSpell ? heldAbility(caster, "kw:quietmagic", /^quiet magic$/iu) : null;
  if (hushed) card.lines.push(loc("line.quiet", { ability: hushed.name }));
  if (called) card.lines.push(loc("line.summonRolled", { formula: summon.roll, total: called.total }));
  // A condition's failure throw (`cast-fail.mjs`) is made after the spend, which stands. A failed spell resolves nothing else: its card carries the throw and the run ends here.
  const failThrow = await failThrowOf(spell, world.actor, { statuses: world.statuses, tradition: world.tradition ?? null, rollDie: deps.rollDie, formula: world.formula });
  if (failThrow) {
    card.castFail = failThrow.record;
    if (failThrow.roll) rolls.push(failThrow.roll);
  }
  if (failThrow?.failed) {
    const message = await deps.post(card, { rolls, mode: answer.visibility || "public", speaker: deps.speaker?.(caster) });
    return { ok: true, castId, messageId: message?.id, applied: [], failed: true };
  }
  // The tradition's procedure performs once the cast has its id and before its first row. What it returned is on the card; a step it did not take, or threw in, posts only its section.
  if (procedure?.perform) {
    const done = await runPerform(procedure, { ...procCtx(invocation.value, level.value, moment), castId, mode, casts: spellTime }, procedureAnswer);
    card.procedure = { kind: procedureKind, sections: done.sections, undo: done.undo };
    rolls.push(...done.rolls);
    if (!done.proceed) {
      const message = await deps.post({ ...card, lines: done.failed ? [loc("line.procedureFailed")] : [] }, { rolls, mode: answer.visibility || "public", speaker: deps.speaker?.(caster) });
      return { ok: true, castId, messageId: message?.id, applied: [], performed: false };
    }
  }
  // The creatures stand only once the cast proceeds. The placement is the summon kind's own step (`cast-kinds.mjs`); a refusal now is a line on the card, and the spend stands.
  let placed = null;
  if (positions || (summon && joining)) {
    placed = await stepOf("summon")({ caster, spell, castId, pick, positions, cast: { castId, casterLevel: level.value, invocationLevel: invocation.value }, rangeFeet: rangeLimit, calling: summon.calling, casterToken: world.casterToken ?? null, joining, card }, deps);
    if (placed?.ok) {
      // The card stores the creature, how many stand (or joined), how long the spell lasts and how many clicks made no creature as a record; each seat's line is worded from it at render (`castCardView`), so the name is read only by a seat that can open the creature. `party` is the party the creatures joined, none where they were placed. A join asked for the pick's count and a click for each position.
      const asked = positions?.length ?? pick.count;
      const made = placed.joined?.length ?? placed.tokenUuids?.length ?? positions?.length ?? 0;
      // The spell's own printed length (a level-scaled or concentration one reads as written), none for an instant.
      const shape = durationShapeOf(spell, deps.lookups, mode);
      const lasts = shape?.shape === "instantaneous" ? "" : displayDuration(shape);
      card.summoned = { sourceUuid: summon.sourceUuid, name: summon.name, n: made, short: Math.max(0, asked - made), duration: lasts, party: placed.party ?? null };
    } else card.lines.push(placed?.reason === "noGm" || !placed ? loc("line.summonNoGm") : loc("line.summonRefused", { reason: placed.notice || placed.reason || "" }));
  }
  // The door is sealed only once the cast proceeds. The write is the seal kind's own step (`cast-kinds.mjs`) and carries this cast's id, which the caster's record keeps; a refusal is a line on the card and a notice to the seat, and the spend stands. A Judge's pick past the range states no range, since the GM's client measures any it is given.
  let sealed = null;
  if (sealPick) {
    const request = { casterUuid: caster.uuid, spellUuid: spell.uuid, castId, sceneId: sealPick.sceneId, wallId: sealPick.wallId, rangeFeet: sealPick.over ? null : sealRange };
    try {
      sealed = (await stepOf(SEAL_ROW_TYPE)({ request, caster, spell, castId }, deps)) ?? { ok: false, reason: "noGm" };
    } catch (error) {
      console.error(`${MODULE_ID} | the seal was not written`, error);
      sealed = { ok: false, reason: "failed" };
    }
    if (!sealed.ok) {
      const why = sealLoc(`refused.${sealed.reason}`);
      card.lines.push(loc("line.sealRefused", { reason: why }));
      (deps.notifyText ?? ((level, text) => notifyGuidance(level, text)))("warn", why);
    }
  }
  let sealLined = false;
  for (const keyed of kept) {
    const { row } = keyed;
    if (isModRow(row)) continue;
    if (row.type === SEAL_ROW_TYPE && sealed?.ok && !sealLined) {
      // The one door this cast sealed, in place of the spell's own line: where it stands and how long it holds, and what its end does to it.
      sealLined = true;
      const shape = durationShapeOf(spell, deps.lookups, mode);
      const lasts = shape?.shape === "instantaneous" ? "" : displayDuration(shape);
      card.lines.push(loc(lasts ? "line.sealed" : "line.sealedOpen", { duration: lasts }), loc("line.sealEnd"));
    } else if ((row.type === "damage" || row.type === "heal") && !resolvesAtCast(row)) {
      // A row that recurs from the later rounds waits for its first moment (`cast-recur.mjs`); the card says so in a line.
      // One that states no die asks now, once, and the die typed rides on the card (`card.dice`) for the turns that roll it; a closed window leaves the row with none.
      if (deps.askDie && damageBlank(row) && instanceCount(row, level.value).value != null) {
        const die = await deps.askDie({ caster, spell, rowKey: keyed.key, castId, lookups: deps.lookups });
        if (die) card.dice = { ...card.dice, [keyed.key]: die };
      }
      card.lines.push(describeSpellEffect(row).text);
    } else if (row.type === "damage" || row.type === "heal") {
      const count = instanceCount(row, level.value);
      if (rowNeedsThrow(row)) {
        // A thrown row whose count the import left blank is thrown at nobody: the card carries the page reference alone.
        card.rows[keyed.key] = { ...cardRow(keyed, {}, { count }), ...(count.value == null ? { blank: true } : {}) };
      } else {
        // A damage row that states no die asks once for this cast; a closed window leaves the row unrolled.
        const asks = Boolean(deps.askDie) && damageBlank(row) && count.value != null;
        const die = asks ? await deps.askDie({ caster, spell, rowKey: keyed.key, castId, lookups: deps.lookups }) : null;
        const thrown = asks && !die ? { total: null, formula: "", detail: "", roll: null } : await rollRow(caster, spell, card, die ? { ...keyed, row: { ...row, roll: die } } : keyed);
        // The board's figure joins the amount rolled, and the row keeps it so the relay reads the amount by the row and not by its dice alone.
        const rolled = withAdded(thrown, figureOf(answer.amount));
        if (rolled.roll) rolls.push(rolled.roll);
        card.rows[keyed.key] = { ...cardRow(keyed, rolled, { count }), ...(rolled.by ? { by: rolled.by } : {}) };
      }
      card.order.push(keyed.key);
    } else if (placeOf(row) === "row" || placeOf(row) === "rowAndLine") {
      // A kind of the dispatch (`cast-kinds.mjs`): a section with an entry per target, and where its place says so a line, which says what the Judge settles by hand.
      card.rows[keyed.key] = cardRow(keyed, {}, { rows: kept });
      card.order.push(keyed.key);
      if (placeOf(row) === "rowAndLine") card.lines.push(kindOf(row.type).lineKey ? loc(kindOf(row.type).lineKey) : describeSpellEffect(row).text);
    } else if (row.type === "summon") {
      // A summon row's own line prints its creature ref (a uuid, or a cookbook id that spells the creature out); the cast's summoning is the card's `summoned` record.
    } else {
      card.lines.push(describeSpellEffect(row).text);
    }
  }
  // A modifier or ward row is a section of the card where it becomes a part or its figure is unread; any other is a line.
  for (const keyed of kept) {
    if (!isModRow(keyed.row)) continue;
    const part = made.parts.find((p) => p.key === keyed.key);
    if (part || made.blank.includes(keyed.key)) {
      card.rows[keyed.key] = modCardRow(keyed, part, /** @type {{save: import("./cast-spared.mjs").Save}} */ (card).save);
      card.order.push(keyed.key);
    } else card.lines.push(describeSpellEffect(keyed.row).text);
  }
  if (card.pickKind) card.lines.push(loc(card.pickKind.defaulted ? "line.pickKindDefault" : "line.pickKind", { kind: card.pickKind.key }));

  const built = await buildTargets({
    tokens: seat.tokens,
    card,
    rows: kept,
    save: card.save,
    situational: card.situational,
    caster,
    casterToken: world.casterToken ?? null,
    extras: castGateExtrasOf(spell, deps.lookups, at),
    saveParts: [...castSaveParts(abilities), ...spellSaveParts(save, { level: level.value, applied: saveMod, label: spell.name })],
    items: answer.items ?? {},
    // Only a Judge's seat lets a target in; the field on a Player's answer counts for nothing.
    allowed: isGM ? answer.allowed : [],
  });
  rolls.push(...built.rolls);
  card.targets = built.targets;
  card.entries = built.entries;
  const bearerKey = bearerToken ? Object.entries(card.targets).find(([, t]) => !t.self && t.uuid === bearerToken.uuid)?.[0] : null;
  if (weapon && bearerKey) {
    card.item = { targetKey: bearerKey, id: weapon.id, name: weapon.name };
    // The dry run: which of the weapon's parts would yield, told on the card; the roll decides again.
    const yields = dryYields(made.parts, { item: weapon, bearer: bearerToken.actor, spell: { id: cookbookId(spell) || null, name: spell.name, cite: card.cite }, sourceAlignment: actorAlignment(caster) || null });
    card.yields = Object.fromEntries(Object.entries(yields).map(([rowKey, to]) => [entryId(bearerKey, rowKey), to]));
  }

  // A thrown row is thrown as many times as its count, split among the targets (the seat's split, else round-robin), one at a time; with no target its card carries a Throw press.
  const thrown = kept.filter(({ row }) => rowNeedsThrow(row));
  const targetKeys = aimedKeys(card);
  for (const keyed of thrown) {
    if (!targetKeys.length || card.rows[keyed.key].count.value == null) continue;
    const split = dealThrows(card, keyed.key, answer.allocation?.[keyed.key]);
    card.allocation[keyed.key] = split;
    for (const targetKey of Object.keys(split)) {
      const token = seat.tokens.find((t) => t.uuid === card.targets[targetKey].uuid) ?? null;
      const made = await throwEntry({ caster, spell, card, keyed, deps, skipDialog: options.skipDialog === true || !board, token, instances: waitingInstances(split[targetKey]) });
      card.entries[entryId(targetKey, keyed.key)] = made.entry;
      Object.assign(card.rows[keyed.key], made.row);
    }
  }

  // A concentration leaves a caster record whatever the rows are: the status held, the tail it outlasts by, flag-timed by its cap where it has one.
  // Rows that all stand for one instant at their own invocation levels are not what the spell's caster concentrates on.
  const instant = kept.length > 0 && kept.every(({ row }) => row.lasts === "instant" && !isRecurring(row) && !(row.invocationFrom == null && row.invocationTo == null));
  const held = instant ? null : card.duration?.held;
  // A row with a lasting of its own that leaves no record on a target (a wall the card only tells of) runs on the caster's.
  const own = kept.find(({ row }) => row.lasts === "own" && !writesRecipientRecord(row))?.row;
  // A row that recurs on the caster's turn recurs while the caster's record stands (`cast-recur.mjs`), so it counts as lasting. An untimed cast writes the record only where such a row asks a cast-wide save: that save's pass ends it (`endCast` in `cast-recur.mjs`), so the record needs no clock and carries no start and no duration. Any other untimed record would never end.
  const castTimed = card.duration && !card.duration.none && (castersTurnRecurs(kept) || kept.some(({ row }) => row.lasts === "duration"));
  const stands = own && !castTimed ? rowDuration(own, card.duration, level.value) : card.duration;
  const timed = castTimed || (own && !stands.none);
  const untimedRecord = !held && !timed && recurringRows(kept, "casterTurn").some(({ row }) => row.recurSave === "cast");
  card.recurs = kept.some(({ row }) => isRecurring(row));
  // A summoning leaves its record whatever its rows are, carrying the id its creatures carry. Unless held it is core-timed with no `startTime` of this module's own, so its end is announced with Dismiss and never deleted silently (`cast-expiry.mjs`).
  // A door sealed leaves its record too, whatever the rows are, since the wall's stamp is ended by that record's deletion and a stamp with no record is ended at the next GM `ready`. It carries the id the stamp carries and names the wall. With no clock of its own to run on, the seal holds until its owner deletes the record.
  // A light row of the spell's own form sheds its light from the caster's record, which the same cast already writes: a reversed cast, a concentration and a summoning write none, and a cast with no clock leaves a bare record the light stays on until its owner deletes it.
  const lightBands = mode === CAST_MODES.normal && !held && !summon ? lightRowsOnCaster(kept) : null;
  if (held || summon || timed || untimedRecord || sealed?.ok || lightBands) {
    const mark = { spell: { uuid: spell.uuid, name: spell.name, img: spell.img }, caster: { uuid: caster.uuid }, castId: sealed?.ok ? castId : placed?.castId || castId, role: "caster", casterLevel: level.value, ...(invocation.value !== null ? { invocationLevel: invocation.value } : {}), ...(sealed?.ok ? { seal: { sceneId: sealPick.sceneId, wallId: sealPick.wallId } } : {}) };
    const bare = untimedRecord || (sealed?.ok && !timed && !summon) || (lightBands && !timed);
    const made = summon ? { ...mark, duration: card.duration } : bare ? mark : { ...mark, startTime: deps.now(), duration: stands };
    const data = held
      ? heldRecordData(mark, { held, now: deps.now(), tail: card.duration.tail, cap: card.duration.cap })
      : spellEffectData(lightBands ? { ...made, light: { bands: lightBands, cite: card.cite } } : made);
    try {
      await deps.record(caster, data);
    } catch (error) {
      console.error(`${MODULE_ID} | the cast record was not written`, error);
    }
  }

  // What recurs on the caster's own turns stands on a record of the cast on the caster as its bearer.
  const { now, record } = /** @type {{ now: () => number, record: (caster: Actor, data: object) => Promise<unknown> }} */ (deps);
  for (const { row, key } of selfAnchors(kept)) {
    try {
      for (const data of conditionRecords(row, card, { startTime: now(), spell, key, anchor: true })) await record(caster, data);
    } catch (error) {
      console.error(`${MODULE_ID} | the record a recurring row stands on was not written`, error);
    }
  }

  const signature = power ? {} : signatureOf(caster, spell, castMagicKind({ tradition: world.tradition, extras, systemClass: spell.system?.class }));
  if (signature.look || signature.order) card.signature = signature;
  const message = await deps.post(card, { rolls, mode: answer.visibility || "public", speaker: deps.speaker?.(caster) });
  if (!power) await noted(deps, { caster, spell, castId, signature });
  const results = await applyAll(message, deps);
  return { ok: true, castId, messageId: message?.id, applied: results, ...(placed ? { placed } : {}) };
}

/** The card's targets a throw can be aimed at: every one but the caster's own. */
const aimedKeys = (card) => Object.entries(card.targets).filter(([, t]) => !t.self).map(([k]) => k);

/**
 * How a thrown row's throws are dealt among the card's targets, by target key, each with at least one. A target the row's gate exempts is
 * thrown at never: the default split deals only among the others, and a throw a typed split assigns to an exempt target is spent.
 * @param {object} card
 * @param {string} rowKey
 * @param {Record<string, unknown>|null} [typed]  the seat's split, by token uuid
 * @returns {Record<string, number>}
 */
function dealThrows(card, rowKey, typed = null) {
  const keys = aimedKeys(card);
  const count = card.rows[rowKey].count.value;
  const open = keys.filter((k) => card.entries[entryId(k, rowKey)]?.state !== "exempt");
  const dealt = count > 1 && typed ? splitFor(count, keys, typed, keys.map((k) => card.targets[k].uuid)) : splitFor(count, open, null);
  return Object.fromEntries(open.map((k) => [k, dealt[k] ?? 0]).filter(([, n]) => n > 0));
}

/**
 * One thrown row at one target: its instances thrown in turn, each core throw
 * aimed at that one token, and the entry they leave with what it adds to the
 * card's row. An instance whose throw is cancelled, or whose token is off the
 * viewed scene (said in a notice), stays at Throw with those after it. The card
 * row takes the damage roll's figures where the row is one throw; a count above
 * one has no single roll to show, so only the formula is kept.
 */
async function throwEntry({ caster, spell, card, keyed, deps, skipDialog, token, instances }) {
  const done = await throwInstances(instances, () => {
    const carrier = spellCarrier(caster, keyed.row, { spell, castId: card.castId, rowKey: keyed.key });
    return deps.throwRow(caster, carrier, skipDialog, token);
  });
  if (done.stopped === "offScene") deps.notify?.("warn", "offScene", { name: token?.name ?? "" });
  const single = (card.rows?.[keyed.key]?.count?.value ?? 1) === 1;
  const row = !done.damage ? {} : single ? done.damage : { formula: done.damage.formula };
  return { entry: { state: instancesState(done.instances), instances: done.instances }, row };
}

/** The notice an apply the relay did not take is told with: no GM, a weapon the card no longer names (a Player's press is blocked there), or the entry staying pending. */
export const applyNotice = (reason) => (reason === "noGm" || reason === "badItem" ? reason : "pendingApply");

/** Apply every target's open entries, on the right client each. An entry that cannot be applied stays pending. */
async function applyAll(message, deps) {
  const results = [];
  for (const [targetKey] of Object.entries(cardOf(message)?.targets ?? {})) {
    const card = cardOf(message);
    const requests = pendingRequests(card, targetKey);
    if (!requests.length) continue;
    const done = await deps.apply(message, targetKey, requests);
    if (!done?.ok) deps.notify("warn", applyNotice(done?.reason), { name: card.targets[targetKey].name });
    results.push({ targetKey, ...done });
  }
  return results;
}

/**
 * Resolve the effect of a ritual a finished project cast (board 17 part C, "Take effect now"): the ordinary cast dialog and
 * card for the researcher's own spell item, with nothing spent, no throw made for the cast and no turn read.
 * @param {Item} spell  the researcher's own ritual spell item
 * @param {object} [deps]  see `liveDeps`
 * @param {Event} [event]  the press, whose right click opens the whole window
 * @returns {Promise<{ok: boolean, reason?: string, castId?: string, messageId?: string}>}
 */
export const castFromProject = (spell, deps, event) => castSpellRun(spell, async () => true, deps, { fromProject: true, event });

/**
 * The claimant for the cast seam. `claims` is synchronous; `ready` loads what it
 * reads (`castReady`) for the casts it could take, the flagged spells on an actor
 * this seat owns.
 * @param {object} [deps]  see `liveDeps`
 * @param {{classFor?: ((actor: object) => object|null)|null, classForAsync?: ((actor: object) => Promise<object|null>)|null}} [claim]  the classes feature's `classForActor` and `classForActorAsync`, kept apart from `deps` since the claimant hands `deps` to the cast whole
 */
export function castSpellClaimant(deps, { classFor = null, classForAsync = null } = {}) {
  /** @type {{user?: () => unknown}} */
  const { user = () => game.user } = deps ?? {};
  return {
    key: CAST_SPELL_KEY,
    ready: async (item) => {
      if (item?.type !== SPELL_TYPE || item.parent?.isOwner !== true || !Object.keys(flagOf(item)).length) return;
      await castReady(item, classForAsync ?? undefined);
    },
    claims: (item, /** @type {{tradition?: string, event?: Event} | undefined} */ options) => castSpellClaims(item, deps?.lookups, classFor, options?.tradition ?? null) || boardClaims(item, options, user()),
    cast: (item, options, spend) => castSpellRun(item, spend, deps, options),
  };
}

/* -------------------------------------------- */
/*  The card's buttons                           */
/* -------------------------------------------- */

/** The spell of a card and the keyed row it names, from the caster's own spell, read at the card's invocation level (`castAt`), once the spell's library twin is held. */
async function rowOfCard(card, rowKey) {
  const spell = spellOfUuid(card.spellUuid);
  const caster = fromUuidSync(card.casterUuid);
  await libraryTwinReady(spell);
  const found = spell ? keyedRows(rowsOf(spell, worldLookups()).rows).find((r) => r.key === rowKey) : null;
  const keyed = found ? { ...found, row: rowAt(found.row, castAt(card)) } : null;
  return { spell, caster, keyed };
}

/** Apply on a press: the card's targets stand, or the presser's targeted tokens become them (the card had none). */
async function pressApply(message, { target, row }) {
  const card = cardOf(message);
  if (!canPressCard(message)) return;
  if (target) {
    const entry = card.entries[entryId(target, row)];
    const result = await requestApply(message, target, [requestOf(row, entry, card)]);
    if (!result.ok) notifyGuidance("warn", loc(`notice.${applyNotice(result.reason)}`, { name: card.targets[target]?.name ?? "" }));
  }
}

/** Presses under way on this client, by message and what each acts on: a second press of the same thing passes while the first is open. */
const pressing = new Set();

/** Run `fn` as the one press of `key` on this client; a press that finds it taken does nothing. */
const once = (key, fn) => holdOnce(pressing, key, undefined, fn);

/**
 * Tell the presser why the GM's client did not write the card, by the reason it
 * answered. A missing GM was told by the transport, and a press already under way
 * needs no word. `revert` words an ownership refusal as a Revert's.
 */
function tellWrite(result, { name = "", revert = false } = {}) {
  const reason = result?.reason;
  if (reason === "noGm" || reason === "inFlight") return;
  const key = reason === "notOwner" ? (revert ? "notice.revert.notOwner" : "notice.writeNotOwner") : reason === "badTarget" ? "notice.noTargets" : reason === "exempt" ? "notice.exempt" : reason === "nothing" ? "notice.revert.nothing" : "notice.writeStale";
  notifyGuidance("warn", loc(key, { name }));
}

/**
 * Write a throw's result to the card: a target the card did not have yet is added
 * with the row's throws allocated to it, and the entry and the card row's figures
 * follow. Run on the client that can edit the card, for its own throw or, from the
 * write relay, for a seat's.
 *
 * @param {object} message  the cast card's chat message
 * @param {object} o
 * @param {string|null} [o.targetKey]  the card's target, or null to add the token as a new one
 * @param {string} o.rowKey
 * @param {object} o.token  the token a new target is made from
 * @param {object[]} o.instances  the instances as the throws left them
 * @param {object} [o.row]  the damage roll's figures to merge into the card's row
 * @param {object|null} [o.allowed]  why a new target a Judge let in was refused
 * @returns {Promise<{targetKey: string, entry: object}>}
 */
export async function writeThrown(message, { targetKey = null, rowKey, token, instances, row = {}, allowed = null }) {
  const key = targetKey || newTargetKey();
  if (!targetKey) {
    await addTargets(message, { [key]: { ...targetOf(token), resist: null, ...(allowed ? { allowed } : {}) } }, {});
    await message.update({ [`flags.${MODULE_ID}.castCard.allocation.${rowKey}.${key}`]: instances.length });
  }
  const entry = { state: instancesState(instances), instances };
  await updateEntry(message, entryId(key, rowKey), entry);
  if (Object.keys(row).length) await message.update({ [`flags.${MODULE_ID}.castCard.rows.${rowKey}`]: { ...cardOf(message).rows[rowKey], ...row } });
  return { targetKey: key, entry };
}

/** @typedef {{resist: object|null, self?: boolean, allowed?: LetIn}} BuiltTarget */

/** The one target built for a token, with its key. */
const letInTarget = (/** @type {{targets: Record<string, BuiltTarget>}} */ { targets }) => {
  const [key = "", made = { resist: null }] = Object.entries(targets).find(([, t]) => !t.self) ?? [];
  return { key, made };
};

/**
 * The targets and entries a posted card's cast opens on tokens, read from the spell's rows at the card's own levels,
 * and those rows.
 * @param {object} card
 * @param {{spell: object, caster: object, tokens: TokenRead[], allowed?: string[]}} from  `allowed` as `buildTargets` takes it
 */
async function targetsBuilt(card, { spell, caster, tokens, allowed = [] }) {
  await racesReady();
  const kept = rowsForMode(rowsOf(spell, worldLookups()).rows, card.mode, card.picks, castAt(card));
  const built = await buildTargets({ tokens, allowed, card, rows: kept, save: card.save, situational: card.situational, caster, casterToken: actorToken(caster), extras: castGateExtrasOf(spell, worldLookups(), castAt(card)), saveParts: [...castSaveParts(castAbilitiesOf(caster, spell, worldLookups(), card.mode)), ...spellSaveParts(saveOf(spell, worldLookups()), { level: card.casterLevel?.value ?? null, applied: card.saveMod === true, label: card.spellName })] });
  return { built, kept };
}

/**
 * Build a card's targets from the given tokens and apply what is pending on them.
 * Run on the client that can edit the card: the card's own, or the GM's for a seat
 * that owns the caster (`magicCastWrite`), with the presser's tokens as the
 * argument since targets are per client.
 *
 * @param {object} message  the cast card's chat message
 * @param {object[]} tokens  token documents with an actor
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function applyTargetsFrom(message, tokens) {
  const card = cardOf(message);
  const { spell, caster } = await rowOfCard(card, "");
  if (!spell || !caster) return { ok: false, reason: "noCard" };
  const { built, kept } = await targetsBuilt(card, { spell, caster, tokens });
  // A thrown row waits for its throw at each target, as one cast at them would.
  const seated = { ...card, targets: built.targets, entries: built.entries };
  const splits = Object.fromEntries(kept.filter(({ key, row }) => rowNeedsThrow(row) && card.rows[key]?.count?.value != null).map(({ key }) => [key, dealThrows(seated, key)]));
  for (const [key, split] of Object.entries(splits)) for (const [k, n] of Object.entries(split)) built.entries[entryId(k, key)] = { state: "throw", instances: waitingInstances(n) };
  await addTargets(message, built.targets, built.entries);
  if (Object.keys(splits).length) await message.update({ [`flags.${MODULE_ID}.castCard.allocation`]: splits });
  const fresh = cardOf(message);
  for (const targetKey of Object.keys(built.targets)) {
    const requests = pendingRequests(fresh, targetKey);
    if (requests.length) await requestApply(message, targetKey, requests);
  }
  return { ok: true };
}

/**
 * Judge the presser's tokens against the card's spell as the cast judged them
 * (`castReach`, read at the card's caster and invocation levels): a Player is
 * blocked by a token beyond the range or past the count and a Judge is warned.
 * A range that cannot be measured (no caster token, another scene) judges none.
 * True where the press stops. The relay holds the same count (`checkTargetsRequest`).
 */
async function stopsOverReach(message, tokens) {
  const card = cardOf(message);
  const { spell, caster } = await rowOfCard(card, "");
  if (!spell || !caster) return false;
  const lookups = worldLookups();
  const at = castAt(card);
  const reach = castReach({
    figures: castFiguresOf(spell, lookups, at),
    level: card.casterLevel?.value ?? null,
    invocation: at.invocationLevel,
    tokens,
    gaps: seatOf(actorToken(caster), tokens).gaps,
    takes: takesTargets(rowsForMode(rowsOf(spell, lookups).rows, card.mode, card.picks, at)),
  });
  const over = Number.isFinite(reach.count) && reach.count > 0 ? new Set(tokens.map((t) => t.uuid)).size - reach.count : 0;
  const stands = game.user.isGM ? "verdict" : "blocked";
  if (reach.range.out.length) notifyGuidance("warn", loc(`notice.${stands}.outOfRange`, { names: reach.range.out.map((o) => o.name).join(", ") }));
  if (over > 0) notifyGuidance("warn", loc(`notice.${stands}.tooManyTargets`, { over, max: reach.count }));
  return !game.user.isGM && (reach.range.out.length > 0 || over > 0);
}

/**
 * Apply with no target on the card: the presser's targets take the rolled rows.
 * The card is built here where this seat can edit it, and by the GM's client
 * (`magicCastWrite`) where it cannot, from the uuids of the presser's tokens.
 * A Player's tokens past the spell's range or count stop the press first.
 */
async function pressApplyTargets(message) {
  const tokens = [...(game.user.targets ?? [])].map((t) => t.document ?? t).filter((t) => t.actor);
  if (!tokens.length) {
    notifyGuidance("warn", loc("notice.noTargets"));
    return;
  }
  if (!canPressCard(message)) return;
  if (await stopsOverReach(message, tokens)) return;
  await once(`targets:${message.id}`, async () => {
    if (canWriteCard(message)) {
      await applyTargetsFrom(message, tokens);
      return;
    }
    if (!(await gmReachable())) return;
    const answer = await requestWrite(WRITE_OPS.targets, message, { tokenUuids: tokens.map((t) => t.uuid) });
    if (!answer.ok) tellWrite(answer);
  });
}

/** Whether a press lets a refused target in: a Judge's right click, and nothing else. */
const letsIn = (/** @type {unknown} */ event) => game.user.isGM && asksBoard(event);

/**
 * The gate of a card's row at a token the presser targets, told where it refuses it; a Judge's right click lets the token in.
 * @param {TokenRead} token
 * @param {{spell: Parameters<typeof castGateExtrasOf>[0], card: Parameters<typeof castAt>[0] & {casterLevel?: {value?: number|null}|null}, row: import("./cast-rows.mjs").SpellRow, event: unknown}} press
 */
function gateOfPress(token, { spell, card, row, event }) {
  const gate = targetGate({ actor: token.actor, extras: castGateExtrasOf(spell, worldLookups(), castAt(card)), row, level: card.casterLevel?.value ?? null, allowed: letsIn(event) });
  if (!gate.affected) notifyGuidance("warn", loc(game.user.isGM ? "notice.exemptJudge" : "notice.exempt", { name: token.name ?? token.actor.name }));
  return gate;
}

/**
 * A Throw press: the instances still waiting at the target are thrown, each at
 * that one token, and the hits apply once none waits. With no target on the card
 * the presser's first target takes all the row's throws, and the card keeps that
 * split; that target is judged for range as an apply's are (`stopsOverReach`).
 * A click throws at once; a right click opens the attack's own window first.
 * The throw is made here, on the seat of an owner of the caster, and its
 * result is written here where this seat can edit the card and by the GM's client
 * (`magicCastWrite`) where it cannot.
 */
async function pressThrow(message, { target, row, event }) {
  const card = cardOf(message);
  const { spell, caster, keyed } = await rowOfCard(card, row);
  const token = target ? fromUuidSync(card.targets[target]?.uuid) : ([...(game.user.targets ?? [])][0]?.document ?? null);
  if (!spell || !caster?.isOwner || !keyed || !token?.actor) {
    notifyGuidance("warn", loc("notice.noTargets"));
    return;
  }
  // The kinds a target's gate and its throw read are loaded first (`racesReady`).
  await racesReady();
  // With no target on the card the row's gate is read here, before a throw is spent on a creature the spell does not reach.
  const gate = target ? null : gateOfPress(token, { spell, card, row: keyed.row, event });
  if (gate?.affected === false) return;
  // The same reach judgment the targeted press makes: a Player's token beyond the range stops the throw, a Judge is warned.
  if (!target && await stopsOverReach(message, [token])) return;
  const writes = canWriteCard(message);
  await once(`throw:${message.id}:${target ? entryId(target, row) : row}`, async () => {
    // The throw is spent before its write is asked for, so a seat that cannot write the card asks first whether a GM is there to.
    if (!writes && !(await gmReachable())) return;
    const held = target ? card.entries?.[entryId(target, row)] : null;
    // An entry from before instances held one throw waiting; a row with no target yet takes all its throws at the presser's token.
    const instances = Array.isArray(held?.instances) ? held.instances : waitingInstances(held ? 1 : (card.rows[row]?.count?.value ?? 1));
    const made = await throwEntry({ caster, spell, card, keyed, deps: liveDeps(), skipDialog: !asksBoard(event), token, instances });
    let targetKey = target;
    if (writes) {
      targetKey = (await writeThrown(message, { targetKey: target || null, rowKey: row, token, instances: made.entry.instances, row: made.row, allowed: gate?.allowed && { ...gate.allowed, rows: [row] } })).targetKey;
    } else {
      const answer = await requestWrite(WRITE_OPS.throw, message, { rowKey: row, targetKey: target || null, ...(target ? {} : { tokenUuid: token.uuid }), instances: made.entry.instances, row: made.row });
      if (!answer.ok) {
        tellWrite(answer, { name: token.name ?? token.actor.name });
        return;
      }
      targetKey = answer.targetKey;
      // The GM's write reaches this client as an update of the message, and the apply reads the target from it.
      for (let n = 0; n < 20 && !cardOf(message)?.targets?.[targetKey]; n++) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (made.entry.state !== "pending") return;
    // The rows that waited on this throw land with it.
    const landed = { ...card, entries: { ...card.entries, [entryId(targetKey, row)]: made.entry } };
    const applied = await requestApply(message, targetKey, pendingRequests(landed, targetKey).filter((r) => r.rowKey === row || card.rows[r.rowKey]?.after === row));
    if (!applied.ok) notifyGuidance("warn", loc(`notice.${applyNotice(applied.reason)}`, { name: /** @type {{name?: string}} */ (token).name ?? "" }));
  });
}

/** @typedef {{targets: Record<string, {uuid: string, name: string, resist?: object|null}>, entries: Record<string, {state?: string}>, rows: Record<string, {count?: {value?: number|null}}>, allocation?: Record<string, Record<string, number>>}} HeldCard A posted card, as far as letting a target in reads it. */

/**
 * The entries a refused target gets once let in: the cast's own for each row that refused it, or the throws no other
 * target was dealt. `short` says that a thrown row had none left.
 * @param {HeldCard} card
 * @param {string} target
 * @param {{kept: import("./cast-rows.mjs").KeyedRow[], opened: Record<string, object|undefined>}} from  `opened` by row key
 */
function letInEntries(card, target, { kept, opened }) {
  /** @type {Record<string, object>} */
  const entries = {};
  /** @type {Array<{rowKey: string, left: number}>} */
  const thrown = [];
  let short = false;
  for (const { key: rowKey, row } of kept.filter(({ key }) => card.entries[entryId(target, key)]?.state === "exempt")) {
    const entry = opened[rowKey];
    if (!rowNeedsThrow(row)) {
      if (entry) entries[entryId(target, rowKey)] = entry;
      continue;
    }
    const dealt = Object.values(card.allocation?.[rowKey] ?? {}).reduce((sum, n) => sum + n, 0);
    const left = (card.rows[rowKey]?.count?.value ?? 0) - dealt;
    if (left > 0) {
      entries[entryId(target, rowKey)] = { state: "throw", instances: waitingInstances(left) };
      thrown.push({ rowKey, left });
    } else short = true;
  }
  return { entries, thrown, short };
}

/**
 * A Judge's right click on the greyed press of a target the spell leaves out: the rows that refused it are
 * opened for it as the cast would have opened them, and land.
 * @param {ChatMessage} message
 * @param {{target?: string, event?: Event}} press
 * @returns {Promise<void>}
 */
async function pressAllow(message, { target, event }) {
  if (!target || !letsIn(event)) return;
  await once(`allow:${message.id}:${target}`, async () => {
    const card = /** @type {HeldCard} */ (cardOf(message));
    const held = card.targets[target];
    const token = /** @type {TokenRead|null} */ (fromUuidSync(held?.uuid ?? ""));
    const { spell, caster } = await rowOfCard(card, "");
    if (!held || !spell || !caster || !token?.actor) {
      notifyGuidance("warn", loc("notice.noTargets"));
      return;
    }
    const { built, kept } = await targetsBuilt(card, { spell, caster, tokens: [token], allowed: [token.uuid] });
    const { key, made } = letInTarget(built);
    const { entries, thrown, short } = letInEntries(card, target, { kept, opened: Object.fromEntries(kept.map((r) => [r.key, built.entries[entryId(key, r.key)]])) });
    if (short) notifyGuidance("warn", loc("notice.noneLeft", { name: held.name }));
    if (!Object.keys(entries).length) return;
    await addTargets(message, { [target]: { ...held, resist: held.resist ?? made.resist, allowed: made.allowed } }, entries);
    if (thrown.length) await message.update(Object.fromEntries(thrown.map(({ rowKey, left }) => [`flags.${MODULE_ID}.castCard.allocation.${rowKey}.${target}`, left])));
    const requests = pendingRequests(cardOf(message), target);
    if (requests.length) await requestApply(message, target, requests);
    for (const { rowKey } of thrown) await pressThrow(message, { target, row: rowKey });
  });
}

/**
 * An Undo press. The entry is taken back here where this seat can write the card and the target's actor, and by the
 * GM's client (`requestUndo`) where it cannot. A refusal of ownership, or of what the GM's client may write, is told
 * to the presser; a missing GM is told by the transport.
 */
async function pressUndo(message, { target, row }) {
  const card = cardOf(message);
  const result = await requestUndo(message, target, row);
  const kept = ["needsOwner", "moved", "overBound"].includes(result.reason);
  // A card, target or entry gone, or already being taken back, shows in the card's own re-render: no notice.
  if (result.ok || (!kept && result.reason !== "notOwner")) return;
  const name = card?.targets?.[target]?.name ?? "";
  notifyGuidance("warn", loc(kept ? "notice.undoKept" : "notice.undoRefused", { name }));
}

/**
 * Whether an actor has exactly one weapon equipped, so a cast needs no pick among the others.
 * @param {{items?: Iterable<{type: string, system?: {equipped?: boolean}}>} | null | undefined} actor
 * @returns {boolean}
 */
const oneInHand = (actor) => [...(actor?.items ?? [])].filter((i) => i.type === "weapon" && i.system?.equipped === true).length === 1;

/**
 * An amount typed over: the press asks for the figure, then the target's hit points
 * are written again by it (`applyOnTarget`'s `set`), through the GM's client where
 * this seat cannot. With no target on the card the rolled row's own figure is changed.
 * @param {ChatMessage} message
 * @param {{target?: string, row: string}} press
 */
async function pressAmount(message, { target, row }) {
  const card = /** @type {import("./cast-amount.mjs").AmountCard} */ (cardOf(message));
  const said = await askAmount(card, { target, row, entry: target ? entryId(target, row) : null }, loc);
  if (said === null) return;
  if (!target) {
    await setRowTotal(message, row, said);
    return;
  }
  const result = await requestApply(message, target, [{ rowKey: row, set: said }]);
  if (!result.ok) notifyGuidance("warn", loc(`notice.${applyNotice(result.reason)}`, { name: card.targets?.[target]?.name ?? "" }));
}

/**
 * A press that says which spells a dispelling ended: the seat ticks them, and the
 * target's records follow (`applyOnTarget`'s `ends`), through the GM's client where this seat cannot write them.
 * @param {ChatMessage} message
 * @param {{target?: string, row: string}} press
 * @returns {Promise<void>}
 */
async function pressEnds(message, { target, row }) {
  if (!target) return;
  const card = /** @type {{targets?: Record<string, {name?: string}>, entries?: Record<string, import("./cast-dispel.mjs").DispelEntry>}} */ (cardOf(message));
  const name = card.targets?.[target]?.name ?? "";
  const ends = await askEnds(card.entries?.[entryId(target, row)], name, loc);
  if (ends === null) return;
  const result = await requestApply(message, target, [{ rowKey: row, ends }]);
  if (!result.ok) notifyGuidance("warn", loc(`notice.${applyNotice(result.reason)}`, { name }));
}

/**
 * A Revert press, for a seat that owns the caster. The tradition's procedure puts
 * back what its performed step did, once, here on the caster's owner's client; the
 * card is then stamped here where this seat can edit it and by the GM's client
 * (`magicCastWrite`) where it cannot.
 */
async function pressRevert(message) {
  const card = cardOf(message);
  const actor = fromUuidSync(card?.casterUuid);
  const writes = canWriteCard(message);
  await once(`revert:${message.id}`, async () => {
    // The revert is spent before its stamp is asked for, so a seat that cannot stamp the card asks first whether a GM is there to.
    if (!writes && !(await gmReachable())) return;
    const done = await runRevert(card, {
      actor,
      spell: spellOfUuid(card?.spellUuid),
      ownsCaster: actor?.isOwner === true,
      kind: card?.procedure?.kind,
      castId: card?.castId,
      now: () => game.time.worldTime,
      roll: (formula) => new Roll(formula).evaluateSync().total,
    });
    if (!done.ok) {
      notifyGuidance("warn", loc(`notice.revert.${done.reason}`));
      return;
    }
    if (writes) {
      await markReverted(message);
      return;
    }
    const answer = await requestWrite(WRITE_OPS.revert, message);
    if (!answer.ok) tellWrite(answer, { revert: true });
  });
}

let unregister = null;

/**
 * Register the claimant after the summoning's, the card's buttons and the
 * relay. Once, at `init`; a second call replaces the first.
 * @param {{classFor?: ((actor: object) => object|null)|null, classForAsync?: ((actor: object) => Promise<object|null>)|null}} [claim]  the classes feature's `classForActor`, without which no tradition's procedure is found, and `classForActorAsync`, which the cast waits on so the bound class is held before `classFor` is asked
 * @returns {() => void}
 */
export function registerCastSpell(claim = {}) {
  unregister?.();
  classReader = typeof claim.classForAsync === "function" ? claim.classForAsync : null;
  addSpellUseClaimant(castSpellClaimant(undefined, claim));
  addAttackContributor(abilityDamageContributor);
  registerCastCardHooks({
    [CARD_ACTIONS.apply]: pressApply,
    [CARD_ACTIONS.applyTargets]: pressApplyTargets,
    [CARD_ACTIONS.throw]: pressThrow,
    [CARD_ACTIONS.allow]: pressAllow,
    [CARD_ACTIONS.amount]: pressAmount,
    [CARD_ACTIONS.ends]: pressEnds,
    [CARD_ACTIONS.undo]: pressUndo,
    [CARD_ACTIONS.revert]: pressRevert,
    [CARD_ACTIONS.recognise]: async (/** @type {unknown} */ message, /** @type {{event: Event}} */ { event }) => (await import("./signature-live.mjs")).pressRecognise(cardOf(message), event),
  });
  void registerCastRelay();
  let done = false;
  const off = () => {
    if (done) return;
    done = true;
    removeSpellUseClaimant(CAST_SPELL_KEY);
    if (unregister === off) {
      unregister = null;
      classReader = null;
    }
  };
  unregister = off;
  return off;
}
