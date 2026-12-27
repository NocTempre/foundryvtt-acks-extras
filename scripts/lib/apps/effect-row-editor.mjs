/* global foundry, game, fromUuid, fromUuidSync */
/**
 * The effect-row editor — one window per row of an `effectsField()` list,
 * and the sheet actions that add, open, delete and reorder rows.
 *
 * The window is handed a STORE — `{key, label, domain, read(), write(rows)}` — and every
 * write goes through `store.write`, so the spell primitive, an ability's
 * extras and a carried item's rows (`GEAR_DOMAIN`) share one editor. The `domain` decides which
 * kinds and subjects the pickers offer (`effectTypesFor`, `effectSubjectsFor`); a stored row keeps its type.
 *
 * The pages (`effect-row-pages.mjs`) share one form, so a change on one submits what the others hold.
 * Edits apply as they are made. A row is addressed by index, so the sheet closes
 * every editor on the store when it deletes or reorders a row. The one exception
 * is a figure on the invocation scale: a spell's kind switch (a button group)
 * offers "By invocation level", and the rungs of the ladder it holds are edited
 * inline and kept as a draft until "Save row" under the last of them, which writes
 * every changed ladder of the row at once. A user the store does not let write
 * sees the rungs read-only, with no Save row (`rung-view.mjs`).
 *
 * A modifier or ward row edits its scope: the kinds it applies against, an
 * alignment (a fixed one or the source's) with its mode, and the enemy test. Each
 * branch of its `anyOf` edits the same clauses, and is text to a user who cannot
 * write the store. A modifier row also edits a light level, which becomes its `light`
 * gate; a row that already carries another kind's shows the select disabled and keeps it.
 *
 * A summon row's creature field takes a dropped Actor, from the sidebar or a
 * compendium, as its uuid, and says under it which creature the ref names.
 * A companion row's `ref` is the importer's entry id and takes no drop.
 *
 * In a spell, a summon row's `ref` and `amount` give way to the list of the
 * creatures the spell may call (`lib/summon-list.mjs`): the summon rows that
 * share the open row's invocation band, format and control, one line each with
 * its creature, where it is from, a Number box and Remove, and under them the
 * drop zone and a uuid box with Add. The list is edited as rows: a Number box
 * writes its row's `amount`, and Add and Remove change the row list, so they
 * close every editor on the store and reopen this row at its new index, and
 * the rungs drafted on it and not yet saved go to the new window unsaved. Each
 * creature reads as the seat can open it: a seat with no Observer on it reads
 * the neutral label and no source, never the name or the ref. The boxes carry
 * no `name`, so the form never submits them; a Number box writes through
 * `writeOnChange`, and a press on Add or Remove folds the other boxes' typed
 * figures into its own write.
 *
 * A spell row's cast behaviour is edited here too: what a passed save does
 * (`saveEffect`), the attack throw it waits on (`delivery`), whether it lasts
 * or repeats (with where a repeat resolves, what its bearer throws first and
 * who it meets), the choice group it belongs to and its option within it
 * (`pick`, `pickOption`), the ceiling on an instance count (`max`), the
 * rounds a `rounds` lasting counts, the size at which a target is exempt, and
 * the reversed form (`reversed`). A spell's modifier row edits what narrows it
 * beyond its scope: the attack kinds it answers, the creature kind the caster
 * picks (`pickKind`), whether it is on the spell's own save (`ownSave`), and a
 * status gate (`gate.status`, `gate.occasion`), shown disabled under a gate of
 * another kind like the light level. A condition row also edits what ends its
 * record (`endsOn`), the conditions written with no clock (`untimed`, offered
 * from the row's own conditions) and the size strictly above which a target is
 * exempt. A tracked kind (`TRACKED_KINDS`) edits `lasts` as the spell's
 * duration or the instant, and the delayed affliction picks the effects it
 * holds back (`effects`). A spellcasting row edits its target, figure and the words it narrows
 * on. A store that names a `cite` (the page the row is read from) puts it in
 * the tooltip of a located figure left blank. A light row edits its three radii
 * (`lightBands`), and a blank one under a store that names a page carries that
 * page alone as its tooltip. `extraordinary` is nullable, since a capture that read none is
 * not a "no": its select offers unset, yes and no, and unset stores null. A
 * row's `key` is a text box; a spell's or an item's row, found by its key, keeps the one it has when the box is emptied.
 *
 * An ability's row and a carried item's row end with the reach group
 * (`reach-edit.mjs`; a spell's row has none): how the item is used (the item's
 * `itemRun.activation.kind`, written through the store's `carrier`, and for
 * a once-only item whether a use spends one of its count, the activation's
 * `uses`), the reach's figure as the import read it (read-only, with its page), a distance
 * or Engaged, who counts, the kinds counted and left out (a pick among the
 * closed kind keys), the unit where one was imported (read-only) and whether
 * players see the ring. The group is disabled for a seat the store does not let
 * write, and an edit of any other field keeps the stored reach as it is.
 */
import { MODULE_ID, LANG_PREFIX, TEMPLATE_TYPE } from "../constants.mjs";
import * as V from "../vocab.mjs";
import { vocabChoices } from "../magic-vocab.mjs";
import { SUMMON_SOURCE_TYPES, creatureOpens, packIdOfUuid } from "../summons-logic.mjs";
import { addSummonCreature, amountFromBox, amountTip, creatureByStamp, creatureView, removeSummonCreature, resolveCreature, summonListOf } from "../summon-list.mjs";
import { writeOnChange } from "../press-safe-change.mjs";
import { makeLoc } from "../util.mjs";
import { cookbookRow } from "../library.mjs";
import { bindSpellSocket, castTimeChoices, spellSocketOf } from "../spell-socket.mjs";
import { SLOT_VOCAB } from "../proficiency-strip.mjs";
import { LIGHT_LEVELS } from "../light.mjs";
import { ATTACK_KINDS } from "../conditions.mjs";
import { ENDS_ON_CAUSES } from "../ends-on.mjs";
import { RungDrafts, isInvocationLadder, stepRungs, withKindChoice } from "../rung-ladder.mjs";
import { rowPages } from "../effect-row-pages.mjs";
import { RUNG_ACTIONS, actionsContext, kindAllowed, kindContext, TABLE_KIND, ladderContext, wireRungs } from "../rung-view.mjs";
import { kindKeys } from "../actor-read.mjs";
import { SIDE_OPTIONS, USE_OPTIONS, kindOptions, mergeReachEdit, reachControls, useKindFor, useOptionOf } from "../reach-edit.mjs";
import { notifyGuidance } from "../notify.mjs";
import { keyboardTabs } from "../tab-keys.mjs";
import { isRecord, samePicks, sayingOfRow } from "../sheet-rows.mjs";
import { readerChoices } from "../ability-readers.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const EDITOR_PREFIX = `${LANG_PREFIX}.effectEditor`;
const loc = makeLoc(EDITOR_PREFIX);

const RUNG_LADDER = `modules/${MODULE_ID}/templates/lib/rung-ladder.hbs`;
const FIGURE_KIND = `modules/${MODULE_ID}/templates/lib/figure-kind.hbs`;
const RUNG_ACTIONS_PARTIAL = `modules/${MODULE_ID}/templates/lib/rung-actions.hbs`;

/**
 * How each field of `effectField()` is edited. `set` renders one box per
 * member; `levelValue` the flat / per-level pair; `list` a comma line.
 */
const FIELD_SPECS = {
  "appliesTo": { kind: "select", choices: (/** @type {string} */ domain) => V.choicesOf(V.effectSubjectsFor(domain)) },
  // A spellcasting row's target is one of the caster's three figures; every other row's a modifier target.
  "target": { kind: "text", list: (/** @type {string} */ domain, /** @type {{type?: string}} */ row) => targetChoices(row) },
  "mode": { kind: "select", choices: () => V.choicesOf(V.EFFECT_MODES) },
  "value": { kind: "levelValue" },
  "forWhat": { kind: "text" },
  "roll": { kind: "text" },
  "rollType": { kind: "select", choices: () => V.choicesOf(V.ROLL_TYPES) },
  "damage": { kind: "set", choices: () => V.choicesOf(V.DAMAGE_TYPES) },
  "effects": { kind: "set", choices: () => V.choicesOf(V.EFFECT_KEYS) },
  "conditions": { kind: "set", choices: () => V.choicesOf(V.CONDITION_KEYS) },
  "healKind": { kind: "select", choices: () => vocabChoices("healKind") },
  "summonFormat": { kind: "select", choices: () => vocabChoices("summonFormat") },
  "control": { kind: "select", choices: () => vocabChoices("controlKind") },
  "controlEnd": { kind: "select", choices: () => vocabChoices("controlEnd") },
  "ref": { kind: "text" },
  "refs": { kind: "list" },
  "amount": { kind: "number" },
  "range": { kind: "number" },
  "sense": { kind: "select", choices: () => V.choicesOf(V.SENSE_TYPES) },
  "vision": { kind: "select", choices: () => V.choicesOf(V.VISION_TYPES) },
  "movementMode": { kind: "select", choices: () => V.choicesOf(V.MOVEMENT_TYPES) },
  "spell": { kind: "text" },
  "frequency": { kind: "select", choices: () => vocabChoices("spellLikeFreq") },
  "wait": { kind: "number", step: "1", min: "0" },
  "waitUnit": { kind: "select", choices: () => vocabChoices("timeUnit") },
  "notEngaged": { kind: "boolean" },
  "spellRef": { kind: "socket" },
  "castingTime": { kind: "select", choices: castTimeChoices },
  "school": { kind: "text" },
  "casterLevelDelta": { kind: "number" },
  "resource": { kind: "select", choices: () => V.choicesOf(V.RESOURCE_KINDS) },
  "action": { kind: "select", choices: () => ({ spend: loc("field.actionSpend"), gain: loc("field.actionGain") }) },
  "unit": { kind: "text" },
  "period": { kind: "text" },
  "restriction": { kind: "text" },
  "trigger": { kind: "select", choices: () => V.choicesOf(V.OUTCOME_TRIGGERS) },
  "consequence": { kind: "text" },
  "naturalMax": { kind: "number" },
  "belowFraction": { kind: "number" },
  "keep": { kind: "select", choices: () => V.choicesOf(V.REROLL_KEEP) },
  "times": { kind: "number" },
  "choose": { kind: "number" },
  "attribute": { kind: "select", choices: () => V.choicesOf(V.ATTRIBUTES) },
  "insteadOf": { kind: "select", choices: () => V.choicesOf(V.ATTRIBUTES) },
  "as": { kind: "text" },
  // The fraction of class level a borrowed table is read at, typed as the page
  // writes it. Blank is the whole level.
  "atLevelNum": { kind: "number", step: "1", min: "1" },
  "atLevelDen": { kind: "number", step: "1", min: "1" },
  "domain": { kind: "select", choices: () => V.choicesOf(V.PROFICIENCY_DOMAINS) },
  "breadth": { kind: "select", choices: () => V.choicesOf(V.PROFICIENCY_BREADTH) },
  "group": { kind: "text" },
  "naturalWeapon": { kind: "select", choices: () => V.choicesOf(V.NATURAL_WEAPONS) },
  "routine": { kind: "text" },
  "condition": { kind: "text" },
  "note": { kind: "text" },
  // Scope: the target-side clauses `scopeApplies` decides. `anyOf` holds branches of them.
  "vsKinds": { kind: "list" },
  "vsAlignment": { kind: "select", choices: () => V.choicesOf(V.ALIGNMENTS) },
  "vsAlignmentOf": { kind: "select", choices: () => V.choicesOf(V.SCOPE_ALIGNMENT_REFERENCES) },
  "vsAlignmentMode": { kind: "select", choices: () => V.choicesOf(V.SCOPE_ALIGNMENT_MODES) },
  "vsEnemy": { kind: "boolean" },
  "anyOf": { kind: "branches" },
  // The markers a feature finds an ability by, offered on a capability row.
  "key": { kind: "text", list: (/** @type {string} */ domain, /** @type {{type?: string}} */ row) => (domain === "ability" && row.type === "capability" ? readerChoices() : {}) },
  "saveEffect": { kind: "select", choices: () => vocabChoices("saveEffect") },
  "delivery": { kind: "select", choices: () => vocabChoices("effectDelivery") },
  "extraordinary": { kind: "select", choices: () => ({ true: loc("field.extraordinaryYes"), false: loc("field.extraordinaryNo") }) },
  "lasts": { kind: "select", choices: (domain, row) => lastsChoices(row) },
  "recur": { kind: "select", choices: () => vocabChoices("effectRecur") },
  "recurAt": { kind: "select", choices: () => vocabChoices("effectRecurMoment") },
  "recurSave": { kind: "select", choices: () => vocabChoices("effectRecurSave") },
  "recurTarget": { kind: "select", choices: () => vocabChoices("effectRecurTarget") },
  // The dice a `rounds` lasting counts: a formula the importer reads from the page.
  "rounds": { kind: "text" },
  // A monsters size key, offered from the size vocabulary where the client has it; free text keeps any stored key.
  "exemptSizeFrom": { kind: "text", list: () => sizeChoices() },
  // The size key a target must be strictly above to be exempt, beside the at-or-above one.
  "exemptSizeOver": { kind: "text", list: () => sizeChoices() },
  // The Hit Dice this row alone reaches: the most, and the figure to stay under.
  "hdCap": { kind: "levelValue" },
  "hdBelow": { kind: "levelValue" },
  // How long an `own` lasting stands.
  "lastsFor.value": { kind: "number", step: "1", min: "0" },
  "lastsFor.unit": { kind: "select", choices: () => V.choicesOf(V.TIME_UNITS) },
  "lastsFor.perLevel": { kind: "boolean" },
  // What a damage row's amount is multiplied by, and the creature kinds it is multiplied against.
  "timesVs.times": { kind: "number", min: "0" },
  "timesVs.kinds": { kind: "list" },
  // A modifier on the saving throw made against the spell itself.
  "ownSave": { kind: "boolean" },
  // A modifier whose creature kind the caster picks at the cast, from the row's `vsKinds`.
  "pickKind": { kind: "boolean" },
  // The kinds of attack a row narrows to, as the bearer defends against it or makes it; blank is every kind.
  "attackKinds": { kind: "set", choices: () => Object.fromEntries(ATTACK_KINDS.map((kind) => [kind, loc(`attackKind.${kind}`)])) },
  // What ends the record a row writes: the bearer's hurt or the bearer's own attack.
  "endsOn": { kind: "set", choices: () => Object.fromEntries(ENDS_ON_CAUSES.map((cause) => [cause, loc(`endsOn.${cause}`)])) },
  // The row's own conditions that are written with no clock; offered only once the row lists a condition.
  "untimed": { kind: "set", hideEmpty: true, choices: (domain, row) => untimedChoices(row) },
  "ifHas": { kind: "list" },
  "appliesToRoll": { kind: "text" },
  // What a spellcasting row narrows on: authored words, a comma line each.
  "schools": { kind: "list" },
  "elements": { kind: "list" },
  "saveCategories": { kind: "list" },
  "bySelection": { kind: "boolean" },
  "perDie": { kind: "boolean" },
  "waives": { kind: "select", choices: () => V.choicesOf(V.SWAP_STEPS) },
  "waived": { kind: "boolean" },
  "max": { kind: "levelValue" },
  // Whether a summon row's ceiling counts Hit Dice.
  "maxHd": { kind: "boolean" },
  "rollBonus": { kind: "levelValue" },
  "rollBonusMax": { kind: "levelValue" },
  "throwDice": { kind: "levelValue" },
  "throwDiceMax": { kind: "levelValue" },
  "pick": { kind: "text" },
  "pickOption": { kind: "text" },
  // The invocation levels a row applies at, both inclusive; a blank side is open.
  "invocationFrom": { kind: "number", step: "1" },
  "invocationTo": { kind: "number", step: "1" },
  "reversed": { kind: "boolean" },
  "stacksWith": { kind: "list" },
  "notStacksWith": { kind: "list" },
  // A limitation's armour limit, written on the row's `gate`: the rung the worn
  // suit may not exceed and whether a shield breaks it. Setting either marks
  // the row an `armourCeiling` limit (`GATE_KIND`).
  "gate.armourMax": { kind: "select", choices: () => Object.fromEntries(SLOT_VOCAB.armour.map((r) => [r.token, game.i18n.localize(r.label)])) },
  "gate.noShield": { kind: "boolean" },
  // A modifier's light gate: the dimmest level at which the row counts, read at
  // the roll. Shown disabled while the row carries a gate of another kind.
  "gate.light": { kind: "select", choices: () => Object.fromEntries(LIGHT_LEVELS.map((level) => [level, game.i18n.localize(`${LANG_PREFIX}.light.level.${level}`)])) },
  // A modifier's status gate: the status the bearer must carry, and whether it
  // holds only where the roll names that occasion. Disabled under another kind of gate.
  "gate.status": { kind: "text", list: () => V.choicesOf(V.CONDITION_KEYS) },
  "gate.occasion": { kind: "boolean" },
  // A modifier's ambush gate, on the same terms.
  "gate.ambush": { kind: "boolean" },
  // A light row's three radii in feet, each blank until typed (`lightBands`).
  "lightBands.daylight": { kind: "number", step: "1", min: "0" },
  "lightBands.bright": { kind: "number", step: "1", min: "0" },
  "lightBands.dim": { kind: "number", step: "1", min: "0" },
  // The reach group of an ability's or a carried item's row: one block, built by `#reachGroup`.
  "reach": { kind: "reach" },
};

/**
 * The words offered for a row's `target`: a spellcasting row's figures, what a
 * dispelling reaches, or the rolls and figures a modifier acts on.
 * @param {{type?: string} | null | undefined} row
 * @returns {Record<string, string>}
 */
function targetChoices(row) {
  if (row?.type === "spellcastingMod") return bucketChoices();
  return row?.type === "dispel" ? vocabChoices("dispelReach") : V.choicesOf(V.MODIFIER_TARGETS);
}

/** The figures of a spellcasting row's `target`, each with the lang label it is offered under. */
function bucketChoices() {
  return Object.fromEntries(SPELLCASTING_TARGETS.map((key) => [key, loc(`bucket.${key}`)]));
}

/**
 * The spell kinds the cast tracks without computing them (a card line and a
 * record, `magic/cast-kinds.mjs` `APPLY_KINDS`), which the library cannot
 * import from the feature above it. Their row edits `lasts` as a choice of the
 * spell's duration or the instant of the cast; `afflictionDelay` also names
 * the effects it holds back, and `purify` is left out since it ends at the
 * cast and keeps its quantity field.
 */
const TRACKED_KINDS = ["transform", "wall", "detect", "dispel", "illusion", "light", "teleport", "createObject", "structural", "curse", "afflictionDelay", "seal"];

/** The `lasts` values a tracked kind's select offers, in the order shown. */
const TRACKED_LASTS = ["duration", "instant", "own"];

/** Is this row a tracked kind whose `lasts` select is the short one? */
const isTrackedRow = (row) => TRACKED_KINDS.includes(row?.type);

/**
 * The choices of a row's `lasts`: a tracked kind offers the spell's duration
 * and the instant, under words that name the record; any other kind offers the
 * whole vocabulary. A stored value outside the short list stays selectable, or
 * the select would fall to blank and the next change rewrite it.
 */
function lastsChoices(row) {
  const all = vocabChoices("effectLasts");
  if (!isTrackedRow(row)) return all;
  const choices = Object.fromEntries(TRACKED_LASTS.map((key) => [key, loc(`lastsTracked.${key}`)]));
  if (row.lasts && !choices[row.lasts]) choices[row.lasts] = all[row.lasts] ?? row.lasts;
  return choices;
}

/** The conditions a row may write with no clock: the ones it lists, and any the row already stores. */
function untimedChoices(row) {
  const keys = new Set([...(row?.conditions ?? []), ...(row?.untimed ?? [])]);
  return Object.fromEntries([...keys].map((key) => [key, V.CONDITION_KEYS[key]?.label ?? key]));
}

/**
 * The size keys a size field offers, `{key: label}`. Lib sits below the
 * monsters feature, so the vocabulary is read off the feature's published
 * config when it is there and is empty otherwise; the field is free text
 * either way.
 */
function sizeChoices() {
  const sizes = globalThis.acksExtras?.monsters?.config?.SIZES ?? {};
  return Object.fromEntries(Object.entries(sizes).map(([key, v]) => [key, game.i18n.localize(v.label ?? key)]));
}

/**
 * The monsters feature's creature types, `{key: {label}}`, read off its
 * published config where the client has it and empty otherwise: lib sits below
 * the feature, and a kinds pick still offers the race keys without it.
 */
function monsterTypes() {
  return globalThis.acksExtras?.monsters?.config?.MONSTER_TYPES ?? {};
}

/** The gate kind a limitation row takes once an armour limit field is set on it. */
const GATE_KIND = "armourCeiling";

/** The gate kind a modifier row takes once a light level is chosen on it. */
const LIGHT_GATE_KIND = "light";

/** The figures a spellcasting row's `target` names; `magic/cast-abilities.mjs` `ABILITY_BUCKETS` is the reader. */
const SPELLCASTING_TARGETS = ["casterLevel", "save", "damage", "ceremony"];

/** The gate kind a modifier row takes once a status is named on it. */
const STATUS_GATE_KIND = "status";

/** The gate kind a modifier row takes once it is marked as counting on an ambush. */
const AMBUSH_GATE_KIND = "ambush";

/** The page reference the store names for its row, where it names one: a string or a function of nothing. */
function citeOfStore(store) {
  const cite = typeof store?.cite === "function" ? store.cite() : store?.cite;
  return typeof cite === "string" ? cite.trim() : "";
}

/** @type {("vsKinds" | "vsAlignment" | "vsAlignmentOf" | "vsAlignmentMode" | "vsEnemy")[]} The clauses a branch of an `anyOf` carries. */
const BRANCH_FIELDS = ["vsKinds", "vsAlignment", "vsAlignmentOf", "vsAlignmentMode", "vsEnemy"];
/** The scope fields a modifier or a ward row edits, in the order they are shown. */
const SCOPE_FIELDS = [...BRANCH_FIELDS, "anyOf"];

/** The radius fields of a light row, widest light level first; each is a member of the row's `lightBands`. */
const LIGHT_BAND_FIELDS = new Set(["lightBands.daylight", "lightBands.bright", "lightBands.dim"]);

/** The fields a modifier row shows only while its target is `swapWaiver`. */
const SWAP_FIELDS = ["waives", "waived"];

/**
 * @param {unknown} name
 * @param {unknown} target
 */
const showsSwap = (name, target) => target === "swapWaiver" || SWAP_FIELDS.every((field) => field !== name);

/** The fields that say how long an `own` lasting stands, shown only while the row lasts so; each is a member of the row's `lastsFor`. */
const OWN_LASTING_FIELDS = ["lastsFor.value", "lastsFor.unit", "lastsFor.perLevel"];
const LASTS_FIELDS = ["lasts", ...OWN_LASTING_FIELDS];

/**
 * @param {unknown} name
 * @param {unknown} lasts
 */
const showsOwnLasting = (name, lasts) => lasts === "own" || OWN_LASTING_FIELDS.every((field) => field !== name);

/** The fields of a kind with no entry of its own in `TYPE_FIELDS`. */
const DEFAULT_FIELDS = ["appliesTo", "value", "range"];

/** The Hit Dice a row alone reaches. */
const HD_FIELDS = ["hdCap", "hdBelow"];

/** Which fields each kind edits, in the order they are shown; the tail is shared. */
const TYPE_FIELDS = {
  // A modifier's tail groups what narrows it: scope, the kind the caster picks, the attack kinds, then the gates.
  modifier: ["appliesTo", "target", ...SWAP_FIELDS, "mode", "value", "perDie", "forWhat", "ownSave", "stacksWith", "notStacksWith", "ifHas", ...SCOPE_FIELDS, "pickKind", "attackKinds", "gate.light", "gate.status", "gate.occasion", "gate.ambush", "endsOn", "appliesToRoll", ...LASTS_FIELDS, "exemptSizeOver", "reversed"],
  ward: ["appliesTo", "value", "range", "saveEffect", ...SCOPE_FIELDS, "endsOn", ...LASTS_FIELDS, "reversed"],
  attributeSubstitution: ["attribute", "insteadOf", "target"],
  throw: ["forWhat", "roll", "rollType", "value"],
  progressionAs: ["as", "atLevelNum", "atLevelDen"],
  proficiencyGrant: ["domain", "breadth", "group"],
  limitation: ["restriction", "forWhat", "appliesToRoll", "gate.armourMax", "gate.noShield"],
  outcome: ["trigger", "naturalMax", "belowFraction", "consequence", "appliesToRoll"],
  requires: ["refs", "choose"],
  grants: ["refs", "choose", "appliesTo", "mode", "value", "atLevelNum", "atLevelDen", ...LASTS_FIELDS, "exemptSizeOver"],
  modifies: ["refs", "domain", "target", "mode", "value", "appliesTo", "appliesToRoll", "ifHas", ...LASTS_FIELDS, "exemptSizeOver"],
  reroll: ["forWhat", "target", "keep", "times"],
  companion: ["ref", "amount"],
  immunity: ["appliesTo", "refs", "damage", "effects", "conditions", ...LASTS_FIELDS, "exemptSizeOver"],
  resistance: ["appliesTo", "damage", "effects", "conditions", ...LASTS_FIELDS],
  susceptibility: ["appliesTo", "damage", "effects", "conditions", ...LASTS_FIELDS],
  sense: ["appliesTo", "sense", "vision", "range", "exemptSizeOver"],
  movement: ["appliesTo", "movementMode", "value", "exemptSizeOver"],
  naturalAttack: ["naturalWeapon", "roll", "damage", "routine"],
  spellLike: ["spellRef", "reversed", "castingTime", "frequency", "value", "wait", "waitUnit"],
  spellcastingMod: ["target", "value", "school", "casterLevelDelta", "schools", "elements", "bySelection", "saveCategories", "perDie", "stacksWith", "notStacksWith", "ifHas"],
  resource: ["resource", "action", "amount", "frequency", "target", "roll"],
  conditionGrant: ["appliesTo", "conditions", "saveEffect", "delivery", ...LASTS_FIELDS, "rounds", "untimed", "endsOn", "recur", "recurAt", "recurSave", "recurTarget", ...HD_FIELDS, "exemptSizeFrom", "exemptSizeOver", "reversed"],
  conditionRemove: ["appliesTo", "conditions"],
  ignite: ["appliesTo", ...LASTS_FIELDS, "rounds", "endsOn", "reversed"],
  economic: ["amount", "unit", "period"],
  capability: ["ref", "appliesTo", "range", "amount", "frequency", "value", "wait", "waitUnit", "restriction", "notEngaged", ...LASTS_FIELDS, "exemptSizeOver", "notStacksWith"],
  damage: ["appliesTo", "roll", "rollBonus", "rollBonusMax", "damage", "value", "max", "timesVs.times", "timesVs.kinds", "saveEffect", "delivery", "throwDice", "throwDiceMax", "extraordinary", ...LASTS_FIELDS, "rounds", "recur", "recurAt", "recurSave", "recurTarget", ...HD_FIELDS, "exemptSizeFrom", "exemptSizeOver", "reversed"],
  heal: ["appliesTo", "healKind", "roll", "rollBonus", "rollBonusMax", "value", "max", "saveEffect", "recur", "recurAt", "recurTarget", "exemptSizeOver", "reversed"],
  summon: ["summonFormat", "ref", "amount", "roll", "value", "max", "maxHd", "hdCap", "vsKinds", "control", "controlEnd"],
  control: ["appliesTo", "control"],
  // Neither kind reads a figure: a save decides whether it lands, and `appliesTo` names who it meets.
  slay: ["appliesTo", "saveEffect", "delivery", ...HD_FIELDS, "reversed"],
  destroyItem: ["appliesTo", "saveEffect", "reversed"],
  // A delayed affliction names the effects it holds back for as long as it lasts.
  afflictionDelay: ["appliesTo", "effects", ...LASTS_FIELDS],
  // The other tracked kinds keep the default figure fields and add how long the record stands.
  ...Object.fromEntries(TRACKED_KINDS.filter((kind) => kind !== "afflictionDelay").map((kind) => [kind, [...DEFAULT_FIELDS, ...LASTS_FIELDS]])),
  // A light row also edits the radius it sheds at each light level.
  light: [...DEFAULT_FIELDS, ...LIGHT_BAND_FIELDS, ...LASTS_FIELDS],
  dispel: [...DEFAULT_FIELDS, "target", ...LASTS_FIELDS],
  transform: [...DEFAULT_FIELDS, "exemptSizeOver", ...LASTS_FIELDS],
};
const TAIL_FIELDS = ["condition", "note"];
/**
 * A step of a level table, and a figure as a row stores it.
 * @typedef {import("../rung-ladder.mjs").Rung} Rung
 * @typedef {import("../rung-ladder.mjs").LevelValue} LevelValue
 */
const SET_FIELDS = new Set(["damage", "effects", "conditions", "attackKinds", "endsOn", "untimed"]);
const LIST_FIELDS = new Set(["refs", "vsKinds", "stacksWith", "notStacksWith", "ifHas", "schools", "elements", "saveCategories", "timesVs.kinds"]);
/** @type {Readonly<Record<string, string>>} What a list field's input is called where it cannot bear the field's own name: an input named `elements` hides its form's `elements`, which `FormDataExtended` reads. */
const INPUT_NAMES = Object.freeze({ elements: "elements.typed" });
/**
 * A level table's accessible name for one control of rung `i`.
 * @type {(what: string, i: number) => string}
 */
const rungLoc = (what, i) => game.i18n.format(`${LANG_PREFIX}.rungEditor.rung.${what}`, { n: i + 1 });
/** The fields edited as a level value, which a merge lays over the stored one rather than replacing. */
const LEVEL_VALUE_FIELDS = new Set(["value", "max", "rollBonus", "rollBonusMax", "throwDice", "throwDiceMax", ...HD_FIELDS]);

/** Whom a cast's row acts on, what its save does, how long it lasts and whether it is the reversed form's: offered on every kind a spell's row can be but a summoning, which a cast reads only the form of. */
const CAST_FIELDS = ["appliesTo", "saveEffect", ...LASTS_FIELDS, "reversed"];

/** The choice group a row belongs to and its option within it: offered on every kind a spell's row can be. */
const PICK_FIELDS = ["pick", "pickOption"];

/** The invocation levels a spell's row applies at, offered beside the pick fields on every kind a spell's row can be. */
const INVOCATION_FIELDS = ["invocationFrom", "invocationTo"];

/** The fields whose control carries a tooltip saying what the field does; each reads `tip.<name>`. */
const TIPPED_FIELDS = new Set([
  "key", "saveEffect", "delivery", "extraordinary", "lasts", "recur", "pick", "reversed", "stacksWith", "notStacksWith",
  "max", "maxHd", "rollBonus", "rollBonusMax", "throwDice", "throwDiceMax", "pickOption", "recurAt", "recurSave", "recurTarget", "rounds", "exemptSizeFrom",
  "exemptSizeOver", "ownSave", "pickKind", "attackKinds", "endsOn", "untimed", "ifHas", "appliesToRoll",
  "schools", "elements", "bySelection", "saveCategories", "perDie", "gate.occasion", "castingTime",
  "invocationFrom", "invocationTo", "controlEnd", ...HD_FIELDS, ...OWN_LASTING_FIELDS, "timesVs.times", "timesVs.kinds",
]);

/** The located figures: while one is blank its tooltip carries the page reference of the store's row, when the store names one. */
const LOCATED_FIELDS = new Set(["rounds", "exemptSizeFrom", "exemptSizeOver", "lastsFor.value", "timesVs.times"]);

/** The fields only a spell's row edits: what a cast does with the row, which no ability row has. */
const SPELL_ONLY_FIELDS = new Set([
  "saveEffect", "delivery", "extraordinary", "lasts", "recur", "pick", "reversed",
  "max", "maxHd", "rollBonus", "rollBonusMax", "throwDice", "throwDiceMax", "pickOption", "recurAt", "recurSave", "recurTarget", "rounds", "exemptSizeFrom", "stacksWith",
  "exemptSizeOver", "ownSave", "pickKind", "endsOn", "untimed", "controlEnd", ...INVOCATION_FIELDS, ...HD_FIELDS, ...OWN_LASTING_FIELDS, "timesVs.times", "timesVs.kinds",
]);

/** What a spell-only field is still offered on, outside a spell: an ability's spellcasting row stacks by it, and a bonus given to allies lasts by it. */
const ABILITY_KEEPS = { spellcastingMod: new Set(["stacksWith"]), spellLike: new Set(["reversed"]), capability: new Set(LASTS_FIELDS) };

/** The name of the reach group among a row's fields. */
const REACH_GROUP = "reach";

/** The domains whose rows the item runner reads a `reach` from: an ability's and a carried item's, never a spell's. */
const REACH_DOMAINS = new Set(["ability", V.GEAR_DOMAIN]);

/** The cast's fields a kind of row is offered in a spell. */
const castFields = (/** @type {string} */ type) => (type === "summon" ? ["reversed"] : CAST_FIELDS);

/**
 * The fields a row of this type edits in a store of this domain; outside a
 * spell the cast's fields are left out, and an ability's or a carried item's
 * row ends with the reach group (`reach`), on every kind.
 */
export const fieldsForType = (type, domain = "spell") => [
  ...new Set([...(TYPE_FIELDS[type] ?? DEFAULT_FIELDS), ...(domain === "spell" ? castFields(type) : []), ...PICK_FIELDS, ...INVOCATION_FIELDS, ...TAIL_FIELDS].filter((name) => domain === "spell" || !SPELL_ONLY_FIELDS.has(name) || ABILITY_KEEPS[type]?.has(name))),
  ...(REACH_DOMAINS.has(domain) ? [REACH_GROUP] : []),
];

/**
 * A level table's typed rungs as the stored array, each laid over the rung at its place
 * so what the window does not show (an outcome, a printed cell) is kept.
 * @param {LevelValue | undefined} stored
 * @param {LevelValue & {breakpoints?: Rung[] | Record<string, Rung>}} fragment
 * @returns {LevelValue}
 */
function withRungs(stored, fragment) {
  const { breakpoints, ...rest } = fragment;
  if (!breakpoints) return rest;
  const had = stored?.breakpoints ?? [];
  /** @type {Rung[]} */
  const typed = Object.values(breakpoints);
  return { ...rest, breakpoints: typed.map((rung, i) => ({ ...had[i], ...rung })) };
}

/**
 * The window's store and edit test, as its table and branch actions use them.
 * @typedef {{index: number, store: {domain?: string, read: () => Record<string, unknown>[], write: (rows: object[]) => Promise<unknown>}, rungs: {editable: () => boolean, discard: (fields: string[]) => void}, render: () => unknown}} RowWindow
 */

/**
 * The change a level table's Add or Remove makes to the open row: the typed table, stepped.
 * @param {unknown} editor
 * @param {unknown} form the form's values
 * @param {string} field
 * @param {string | undefined} index
 * @returns {Record<string, LevelValue>}
 */
function steppedTable(editor, form, field, index) {
  const { store, index: place } = /** @type {RowWindow} */ (editor);
  const typed = /** @type {Record<string, unknown> | null} */ (form);
  return { [field]: stepRungs(mergeLevelValue(store.read()[place]?.[field], typed?.[field] ?? {}), index) };
}

/**
 * Write the open row of `win` with the form's values, and a branch of its `anyOf` added, or the one at `index` taken out.
 * @param {unknown} editor
 * @param {unknown} form
 * @param {string | undefined} index
 */
async function writeBranches(editor, form, index) {
  const win = /** @type {RowWindow} */ (editor);
  const rows = win.store.read();
  const current = rows[win.index];
  if (!current || !win.rungs.editable()) return;
  /** @type {{anyOf?: Branch[]}} */
  const next = withRowDefaults(mergeRowEdit(current, form ?? {}), win.store.domain);
  const branches = [...(next.anyOf ?? [])];
  if (index === undefined) branches.push({ vsAlignmentMode: ROW_DEFAULTS.vsAlignmentMode });
  else branches.splice(Number(index), 1);
  rows[win.index] = { ...next, ...(current.origin ? { origin: "" } : {}), anyOf: branches };
  await win.store.write(rows);
  win.render();
}

/**
 * One branch of an `anyOf`: the target-side clauses, all of which hold where it applies.
 * @typedef {{vsKinds?: string[], vsAlignment?: string, vsAlignmentOf?: string, vsAlignmentMode?: string, vsEnemy?: boolean}} Branch
 */

/**
 * The stored branches of an `anyOf` with what the form holds laid over each; a list, which no control submits, is ignored.
 * @param {unknown} stored
 * @param {unknown} fragment the form's branches, keyed by place
 * @returns {Branch[]}
 */
function withBranches(stored, fragment) {
  const had = /** @type {Branch[]} */ (stored);
  const typed = /** @type {Record<string, Branch> | undefined} */ (Array.isArray(fragment) ? undefined : fragment);
  return had.map((branch, i) => ({ ...branch, ...typed?.[i] }));
}

/**
 * A stored level value with the fragment its controls hold laid over it.
 * @param {unknown} stored
 * @param {unknown} fragment
 * @returns {object}
 */
function mergeLevelValue(stored, fragment) {
  const had = /** @type {LevelValue | undefined} */ (stored);
  return { ...had, ...withKindChoice(had, withRungs(had, /** @type {LevelValue} */ (fragment))) };
}

/** What a row outside a spell's holds in a choice nobody set: the values the row schema starts with. */
const ROW_DEFAULTS = Object.freeze({ appliesTo: "self", vsAlignmentMode: "gate" });

/**
 * An edited row with its unset choices as `ROW_DEFAULTS` states them. A spell's row (`domain`) keeps a blank subject,
 * which says that the row names nobody.
 * @template {Record<string, unknown>} T
 * @param {T} row
 * @param {string} [domain] the store's domain
 * @returns {T}
 */
export function withRowDefaults(row, domain) {
  if (domain === "spell") return row;
  const unset = Object.entries(ROW_DEFAULTS).filter(([field]) => row[field] === "");
  return { ...row, ...Object.fromEntries(unset) };
}

/**
 * The row an edit makes: the window's fields laid over the stored row, so a
 * field the window does not show keeps what the row holds, and an `anyOf`
 * gains or loses no branch by it. An edit makes the row
 * the Judge's, since a repair replaces the importer's rows (`origin:
 * "register"`) and keeps the others; a form that says what the row says is no
 * edit, and gives the stored row back.
 * @param {object} current the stored row
 * @param {object} form the fields the window holds, as `FormDataExtended` reads them
 */
export function mergeRowEdit(current, form) {
  const next = { ...current, ...form };
  // A list box reads its picks in its own order: the same picks keep the row's.
  for (const field of Object.keys(form)) if (samePicks(current[field], form[field])) next[field] = current[field];
  if (current.anyOf === undefined) delete next.anyOf;
  else next.anyOf = withBranches(current.anyOf, form.anyOf);
  // A row found by its key never loses it, and a row that names none gains no blank one; an unset mark is null, not a "no".
  if ("key" in form) {
    const key = typeof form.key === "string" ? form.key.trim() : "";
    if (key) next.key = key;
    else if (current.key === undefined) delete next.key;
    else next.key = current.key;
  }
  if ("extraordinary" in form) next.extraordinary = form.extraordinary === true || form.extraordinary === "true" ? true : form.extraordinary === false || form.extraordinary === "false" ? false : null;
  // A level value arrives as the fragment its controls hold, merged into the stored one
  // so a ladder the controls do not show keeps its rungs. The kind switch's invocation
  // choice becomes the conditional on that scale (`withKindChoice`).
  for (const name of LEVEL_VALUE_FIELDS) {
    if (form[name] && typeof form[name] === "object") next[name] = mergeLevelValue(current[name], form[name]);
  }
  // The radii arrive as a fragment and merge member by member into the stored ones, so a radius the controls do not carry keeps its figure.
  if (form.lightBands && typeof form.lightBands === "object") next.lightBands = { ...current.lightBands, ...form.lightBands };
  // The reach group arrives as the controls' values and edits the stored reach member by member (`mergeReachEdit`):
  // a reach no control changed stays as stored, and a row with none stays without one.
  if ("reach" in form) {
    const reach = mergeReachEdit(current.reach, form.reach);
    if (reach !== undefined || "reach" in current) next.reach = reach;
    else delete next.reach;
  }
  // A frequency picked here is the Judge's own: the phrase the importer read
  // for the previous one no longer describes it.
  if ("frequency" in form && form.frequency !== (current.frequency ?? "")) delete next.frequencyText;
  // The gate's fields arrive as a fragment: merged into the row's gate, never
  // over it, and the row keeps its kind or takes the armour limit's once a
  // field of it is set; a row that sets none stays a plain limitation.
  // The status gate's fields are set apart: they never ride into another kind's gate.
  const { status, occasion, ambush, ...fragment } = form.gate && typeof form.gate === "object" ? form.gate : {};
  // An unticked box on a gate that says nothing about shields goes on saying nothing.
  if (fragment.noShield === false && typeof current.gate?.noShield !== "boolean") delete fragment.noShield;
  if (current.gate === undefined) delete next.gate;
  else next.gate = current.gate;
  if (form.gate && typeof form.gate === "object" && (current.gate?.kind || fragment.armourMax || fragment.noShield)) next.gate = { ...current.gate, ...fragment, kind: current.gate?.kind || GATE_KIND };
  if (form.gate && typeof form.gate === "object" && "light" in fragment) {
    const gate = lightGateOf(current.gate, fragment.light);
    if (gate) next.gate = gate;
    else delete next.gate;
  }
  if (form.gate && typeof form.gate === "object" && "status" in form.gate) {
    const gate = statusGateOf(next.gate, status, occasion);
    if (gate) next.gate = gate;
    else delete next.gate;
  }
  if (form.gate && typeof form.gate === "object" && "ambush" in form.gate) {
    const gate = ambushGateOf(next.gate, ambush === true || ambush === "true");
    if (gate) next.gate = gate;
    else delete next.gate;
  }
  if (sayingOfRow(next) === sayingOfRow(current)) return { ...current };
  if (current.origin) next.origin = "";
  return next;
}

/**
 * A row's gate once its light level is set or cleared. A level makes the gate
 * a `light` gate; a blank one removes the light gate and leaves whatever else
 * the stored gate holds. A gate of another kind is returned as stored: the
 * light level never replaces it.
 * @param {object|undefined} stored the row's stored gate
 * @param {string} light the chosen level, "" for none
 * @returns {object|undefined} the gate the row now holds, undefined for none
 */
function lightGateOf(stored, light) {
  if (stored?.kind && stored.kind !== LIGHT_GATE_KIND) return stored;
  const rest = { ...stored };
  delete rest.light;
  if (light) return { ...rest, kind: LIGHT_GATE_KIND, light };
  delete rest.kind;
  return Object.keys(rest).length ? rest : undefined;
}

/**
 * A row's gate once its status is named or cleared. A status makes the gate a
 * `status` gate, carrying `occasion` only while it is on; a blank one removes
 * the status gate and leaves whatever else the stored gate holds. A gate of
 * another kind is returned as stored: a status never replaces it.
 * @param {object|undefined} stored the row's gate so far
 * @param {string} status the status id, "" for none
 * @param {boolean} occasion whether the gate holds only where the roll names its status
 * @returns {object|undefined} the gate the row now holds, undefined for none
 */
function statusGateOf(stored, status, occasion) {
  if (stored?.kind && stored.kind !== STATUS_GATE_KIND) return stored;
  const rest = { ...stored };
  delete rest.status;
  delete rest.occasion;
  const named = String(status ?? "").trim();
  if (named) return { ...rest, kind: STATUS_GATE_KIND, status: named, ...(occasion === true || occasion === "true" ? { occasion: true } : {}) };
  delete rest.kind;
  return Object.keys(rest).length ? rest : undefined;
}

/**
 * A row's gate once its ambush box is ticked or cleared, on the terms of `statusGateOf`.
 * @param {unknown} stored the row's gate so far
 * @param {boolean} on
 * @returns {object|undefined} the gate the row now holds, undefined for none
 */
function ambushGateOf(stored, on) {
  const gate = isRecord(stored) ? stored : {};
  if (gate["kind"] && gate["kind"] !== AMBUSH_GATE_KIND) return gate;
  const rest = Object.fromEntries(Object.entries(gate).filter(([key]) => key !== "kind" && key !== "ambush"));
  if (on) return { ...rest, kind: AMBUSH_GATE_KIND, ambush: true };
  return Object.keys(rest).length ? rest : undefined;
}

/**
 * An `anyOf` as the one line the editor shows: each branch's clauses joined,
 * the branches joined by "or". Alignment words come from the lang, never from
 * a stored string.
 * @param {object[]} anyOf the stored branches
 * @param {(key: string, data?: object) => string} say the editor's lang reader, `scope.<key>`
 */
export function anyOfText(anyOf, say) {
  const branchText = (branch) => {
    const parts = [];
    if (branch.vsEnemy === true) parts.push(say("scope.enemy"));
    if (branch.vsKinds?.length) parts.push(say("scope.kinds", { kinds: [...branch.vsKinds].join(", ") }));
    const except = branch.vsAlignmentMode === "except";
    if (branch.vsAlignmentOf === "source") parts.push(say(except ? "scope.sourceExcept" : "scope.source"));
    if (branch.vsAlignment) parts.push(say(except ? "scope.alignmentExcept" : "scope.alignment", { alignment: V.ALIGNMENTS[branch.vsAlignment]?.label ?? branch.vsAlignment }));
    return parts.join(" · ");
  };
  return (anyOf ?? []).map(branchText).join(` ${say("scope.or")} `);
}

/**
 * Whom a row's effect is held to, in the editor's own words: its clauses, then any one of its branches. Blank where it is held to nobody.
 * @param {object & {anyOf?: object[]}} row
 */
export const rowScopeText = (row) => [anyOfText([row], loc), anyOfText(row.anyOf ?? [], loc)].filter((words) => words.trim()).join(" · ");

/**
 * Move a row of a store to another place in its list.
 * @param {{key?: string, read: () => object[], write: (rows: object[]) => Promise<unknown>}} store
 * @param {number} from
 * @param {number} to
 */
export async function moveEffectRow(store, from, to) {
  const rows = store.read();
  if (from === to || [from, to].some((index) => !(Number.isInteger(index) && index >= 0 && index < rows.length))) return;
  await closeEffectEditors(store);
  const [moved] = rows.splice(from, 1);
  rows.splice(to, 0, moved);
  await store.write(rows);
}

/** The Number boxes whose typed figure a write has already taken, so the press-held write that follows it does nothing. */
const taken = new WeakSet();

/** The compendium a uuid is in, from the world's pack registry; null with none. */
const worldPackOf = (uuid) => game.packs?.get?.(packIdOfUuid(uuid)) ?? null;

/** A stored `amount` as a Number box compares it: blank is null. */
const storedAmount = (value) => (String(value ?? "").trim() === "" ? null : Number(value));

/**
 * A store as a window writes it: the store itself with a `write` that sends
 * nothing where the user may not write its document (`editable()`, Foundry's
 * ownership), answering the rows it was given. A change that reaches a
 * disabled or read-only window by any route then never asks the server for a
 * write it would refuse.
 */
function writableOnly(store) {
  return Object.assign(Object.create(store), {
    write: async (rows, options) => (store.editable?.() === true ? store.write(rows, options) : rows),
  });
}

/**
 * A level table's rungs as the template draws them.
 * @param {unknown} value the level value
 */
const tableRows = (value) => (/** @type {LevelValue} */ (value).breakpoints ?? []).map((rung, i) => ({ ...rung, atLabel: rungLoc("at", i), valueLabel: rungLoc("value", i), removeLabel: rungLoc("remove", i) }));

/**
 * Whether the editor shows `row`'s `anyOf`: always where its controls write, else where it holds a branch.
 * @param {{anyOf?: Branch[]}} row
 * @param {unknown} editor
 */
const showsBranches = (row, editor) => /** @type {RowWindow} */ (editor).rungs.editable() || Boolean(row.anyOf?.length);

/**
 * The branches of a row's `anyOf` as the template draws them, each with a control for every clause.
 * @param {unknown} branches
 * @param {{domain: string, row: object}} of the vocabulary and the row the choices are read for
 */
const branchRows = (branches, { domain, row }) =>
  [.../** @type {Iterable<Branch>} */ (branches ?? [])].map((branch, i) => ({
    label: loc("branch.title", { n: i + 1 }),
    removeLabel: loc("branch.remove", { n: i + 1 }),
    fields: BRANCH_FIELDS.map((name) => {
      /** @type {{kind: string, choices?: (domain: string, row: object) => Record<string, string>}} */
      const { kind, choices } = FIELD_SPECS[name];
      const value = branch[name];
      return { name: `anyOf.${i}.${name}`, kind, label: loc(`field.${name}`), checked: value === true, choices: choices?.(domain, row), value: Array.isArray(value) ? value.join(", ") : (value ?? "") };
    }),
  }));

/**
 * The kinds a form's branches hold as typed text, split into lists in place.
 * @param {unknown} branches keyed by place
 */
function splitBranchKinds(branches) {
  for (const branch of Object.values(/** @type {Record<string, {vsKinds?: string | string[]}>} */ (branches ?? {}))) {
    if (typeof branch.vsKinds === "string") branch.vsKinds = branch.vsKinds.split(",").map((s) => s.trim()).filter(Boolean);
  }
}

/** One row of one list, in a window of its own. */
export class EffectRowEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  /**
   * @param {object} options
   * @param {{key: string, label: string, domain: string, read: Function, write: Function, editable: Function}} options.store
   *   `editable()` answers whether this user may write the store's document; a store without it is read-only.
   * @param {number} options.index the row's position in `store.read()`
   */
  constructor({ store, index, ...options } = {}) {
    super({ id: `acks-extras-effect-${foundry.utils.randomID(8)}`, ...options });
    this.store = store ? writableOnly(store) : store;
    this.index = index;
  }

  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["acks-ui", "acks", "acks-extras", "acks-extras-scroll", "acks-extras-effect-editor", "acks-extras-win--board"],
    position: { height: "auto" },
    window: { icon: "fa-solid fa-gears", contentClasses: ["standard-form"], resizable: true },
    form: { handler: EffectRowEditor.#onChange, submitOnChange: true, closeOnSubmit: false },
    actions: { ...RUNG_ACTIONS, figureKind: EffectRowEditor.#onFigureKind, tableRungAdd: EffectRowEditor.#onTableRung, tableRungRemove: EffectRowEditor.#onTableRung, branchAdd: EffectRowEditor.#onBranch, branchRemove: EffectRowEditor.#onBranch, summonAdd: EffectRowEditor.#onSummonAdd, summonRemove: EffectRowEditor.#onSummonRemove },
  };

  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    form: { template: `modules/${MODULE_ID}/templates/lib/effect-row-editor.hbs`, templates: [RUNG_LADDER, FIGURE_KIND, RUNG_ACTIONS_PARTIAL], scrollable: [""] },
  };

  static TABS = { primary: { tabs: [{ id: "row" }, { id: "effects" }, { id: "amount" }, { id: "time" }, { id: "save" }, { id: "limits" }, { id: "notes" }], initial: "row", labelPrefix: `${EDITOR_PREFIX}.page` } };
  tabGroups = { primary: "row" };

  /**
   * The rungs of this row's ladders as drafts, keyed by field (`value`, `max`).
   * They live on the window, apart from the form, so a redraw after any other
   * field's write keeps them; closing the window drops them.
   */
  rungs = new RungDrafts({ read: (field) => foundry.utils.getProperty(this.store.read()[this.index] ?? {}, field), editable: () => this.store.editable?.() === true });

  /** The type the window rendered with, so a change event reads the fields that are on screen. */
  #shownType = null;

  /** Set once the window is closing: a write held from a press waits for nothing after it. */
  #gone = false;

  /** @override */
  async close(options) {
    this.#gone = true;
    return super.close(options);
  }

  /** @override — a box of the creature list is written by the list, and the item's use select by the item, never by the form's submit. */
  _onChangeForm(formConfig, event) {
    if (event?.target?.closest?.("[data-acks-extras-summon-list]")) return;
    if (event?.target?.matches?.("[data-acks-extras-item-use]")) return this.#applyUse(event.target.value);
    if (event?.target?.matches?.("[data-acks-extras-item-uses]")) return this.#applyUses(event.target.checked === true);
    return super._onChangeForm(formConfig, event);
  }

  /** @override */
  get title() {
    const row = this.#row();
    const kind = V.EFFECT_TYPES[row?.type]?.label ?? row?.type ?? "";
    return `${this.store.label} — ${kind}`;
  }

  #row() {
    return this.store.read()[this.index] ?? null;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const row = this.#row();
    // The row went away underneath us — deleted from the sheet, or the item
    // rebuilt. Close rather than render an editor over nothing.
    if (!row) {
      this.close();
      return context;
    }
    const domain = this.store.domain ?? "ability";
    this.#shownType = row.type;
    context.row = row;
    context.types = V.choicesOf(V.effectTypesFor(domain));
    // A stored kind outside the domain's picker stays selectable, or the
    // select would fall to its first option and the next change rewrite it.
    if (row.type && !context.types[row.type]) context.types[row.type] = V.EFFECT_TYPES[row.type]?.label ?? row.type;
    context.none = loc("none");
    // A spell's summon row lists its creatures in one block where `ref` stood, and its number rides on each line.
    const listed = domain === "spell" && row.type === "summon";
    const names = ["key", ...fieldsForType(row.type, domain)].filter((name) => !(listed && name === "amount") && showsSwap(name, row.target) && showsOwnLasting(name, row.lasts));
    const cite = citeOfStore(this.store);
    // The row's ladders, in the order shown: one Save row writes every changed one.
    const ladders = domain === "spell" ? names.filter((name) => FIELD_SPECS[name]?.kind === "levelValue" && isInvocationLadder(foundry.utils.getProperty(row, name))) : [];
    context.fields = names.filter((name) => name !== "anyOf" || showsBranches(row, this)).map((name) => {
      if (listed && name === "ref") return { name, kind: "creatures", label: loc("creatures"), lines: this.#creatureLines(cite) };
      if (name === REACH_GROUP) return this.#reachGroup(row);
      const spec = FIELD_SPECS[name] ?? { kind: "text" };
      const value = foundry.utils.getProperty(row, name);
      const field = { name, kind: spec.kind, label: loc(`field.${name}`) };
      if (name === "spellRef") {
        Object.assign(field, { socket: spellSocketOf(row, this.store) });
      } else if (spec.kind === "branches") {
        if (this.rungs.editable()) field.branches = branchRows(value, { domain, row });
        else Object.assign(field, { kind: "readonly", text: anyOfText(value, loc) });
      } else if (spec.kind === "readonly") {
        field.text = String(value ?? "");
      } else if (spec.kind === "boolean") {
        field.checked = value === true;
      } else if (spec.kind === "select") {
        field.choices = spec.choices(domain, row);
        if (name === "castingTime") Object.assign(field, { blank: loc("castTime.spell") });
        field.value = typeof value === "boolean" ? String(value) : (value ?? "");
      } else if (spec.kind === "set") {
        const have = new Set([...(value ?? [])]);
        field.options = Object.entries(spec.choices(domain, row)).map(([key, label]) => ({ key, label, checked: have.has(key) }));
      } else if (spec.kind === "levelValue") {
        // A bare number is a valid flat value; it is shown in the flat box.
        const v = typeof value === "number" ? { kind: "flat", flat: value } : (value ?? {});
        const kind = v.kind || "flat";
        field.value = v;
        // An ability's switch has no invocation choice, so a ladder on that scale there is shown as the kind it is stored under.
        field.isInvocation = domain === "spell" && isInvocationLadder(v);
        field.isFlat = kind === "flat";
        field.isPerLevel = kind === "perLevel";
        field.isTable = kind === TABLE_KIND;
        if (field.isTable) field.rungs = tableRows(v);
        field.kindGroup = kindContext(name, field.label, v, { invocation: domain === "spell", table: domain === "ability" || field.isTable, field: name, editable: this.rungs.editable() });
        field.rounds = V.choicesOf(V.VALUE_ROUNDING);
        if (field.isInvocation) field.ladder = ladderContext(this.rungs, name, { group: "row", keys: ladders, cite, idBase: this.id });
      } else if (spec.kind === "list") {
        field.value = [...(value ?? [])].join(", ");
        field.input = INPUT_NAMES[name];
      } else {
        field.value = value ?? "";
        if (spec.kind === "number") {
          field.step = spec.step ?? "any";
          field.min = spec.min ?? "";
        }
        if (spec.list) field.list = Object.entries(spec.list(domain, row)).map(([key, label]) => ({ key, label }));
      }
      if (TIPPED_FIELDS.has(name)) field.tip = loc(`tip.${name}`);
      // A located figure left blank carries the page it is read from, and no figure.
      if (LOCATED_FIELDS.has(name) && cite && !String(field.value ?? "").trim()) field.tip = [field.tip, loc("tip.cite", { cite })].join(" · ");
      // A tracked kind's tooltips name what the field does to its record, and carry the store's page where it names one.
      if (name === "lasts" && isTrackedRow(row)) field.tip = [loc("tip.lastsTracked"), cite && loc("tip.cite", { cite })].filter(Boolean).join(" · ");
      // The end of a summons' control names the store's page beside the chapter the tooltip cites.
      if (name === "controlEnd" && cite) field.tip = [field.tip, loc("tip.cite", { cite })].join(" · ");
      if (name === "effects" && row.type === "afflictionDelay") field.tip = [loc("tip.effectsDelay"), cite && loc("tip.cite", { cite })].filter(Boolean).join(" · ");
      // A radius says what the field is, in feet; left blank under a store that names a page it carries that page alone, with no figure and no words about one.
      if (LIGHT_BAND_FIELDS.has(name)) field.tip = cite && !String(field.value ?? "").trim() ? loc("tip.cite", { cite }) : loc("tip.lightBand");
      if (name === "gate.light") {
        field.disabled = Boolean(row.gate?.kind) && row.gate.kind !== LIGHT_GATE_KIND;
        field.tip = loc(field.disabled ? "lightLocked" : "lightTip");
      }
      if (name === "gate.status" || name === "gate.occasion") {
        field.disabled = Boolean(row.gate?.kind) && row.gate.kind !== STATUS_GATE_KIND;
        field.tip = loc(field.disabled ? "statusLocked" : name === "gate.status" ? "statusTip" : "tip.gate.occasion");
      }
      if (name === "gate.ambush") {
        field.disabled = Boolean(row.gate?.kind) && row.gate.kind !== AMBUSH_GATE_KIND;
        field.tip = loc(field.disabled ? "ambushLocked" : "tip.gate.ambush");
      }
      if (name === "ref" && row.type === "summon") {
        field.drop = true;
        const named = field.value ? resolveCreature(field.value, this.#creatureLookups())?.name : null;
        field.refLine = !field.value ? "" : named ? loc("refNames", { name: named }) : loc("refUnknown");
      }
      return field;
    });
    // A set offering nothing (conditions the row does not list) is left off the window.
    /** @type {{name: string, options?: object[], ladder?: object, ladderActions?: object}[]} */
    const fields = context.fields.filter((field) => !(FIELD_SPECS[field.name]?.hideEmpty && !field.options?.length));
    // One bar under the last ladder saves them all: a rung is a draft until then, while every other field is written as it changes.
    const last = fields.findLast((field) => field.ladder);
    if (last && this.rungs.editable()) last.ladderActions = actionsContext(this.rungs, { group: "row", keys: ladders, idBase: this.id, saveLabel: "saveRow" });
    Object.assign(context, { fields }, rowPages(fields, context.tabs ?? {}, this.tabGroups));
    return context;
  }

  /**
   * The reach group of the open row, as the template draws it. Every control
   * shows what the stored reach holds (`reachControls`) and the group is
   * disabled for a seat the store does not let write, so it submits nothing.
   * The use select is the item's, offered only under a store that hands over
   * a `carrier`, and the tick box for a once-only item (`once`, the item's `uses`) is the item's too; the figure and the unit are read-only, read from the import
   * and carrying the page they were read from. The reach's `radius`, `save`,
   * `immunity`, `lasts`, `modifier`, `on`, `saveWhen`, `filter.unit` and
   * `filter.self` are never written from here (`reach-edit.mjs`).
   */
  #reachGroup(row) {
    const { carrier } = this.store;
    const stored = row.reach && typeof row.reach === "object" ? row.reach : null;
    const shown = reachControls(stored);
    const libSay = makeLoc(LANG_PREFIX);
    const face = carrier?.reachFace?.({ radius: stored?.radius ?? null, engaged: shown.engaged }, libSay);
    const use = useOptionOf(carrier?.activationKind?.());
    const types = monsterTypes();
    const closed = kindKeys(Object.keys(types));
    const pick = (name) => ({
      name: `reach.${name}`,
      label: loc(`reach.${name}Label`),
      tip: loc(`reach.${name}Tip`),
      options: kindOptions(closed, shown[name]).map((key) => ({ key, label: game.i18n.localize(types[key]?.label ?? key), checked: shown[name].includes(key) })),
    });
    const unit = stored?.filter?.unit && stored.filter.unit !== "any" ? V.REACH_UNITS[stored.filter.unit]?.label : "";
    return {
      name: REACH_GROUP,
      kind: "reach",
      label: loc("reach.title"),
      disabled: this.store.editable?.() !== true,
      use: carrier?.setActivation ? { label: loc("reach.useLabel"), disabled: carrier.raised?.() === true, tip: loc(carrier.raised?.() === true ? "reach.useRaisedTip" : "reach.useTip"), value: use, choices: Object.fromEntries(USE_OPTIONS.map((key) => [key, loc(`reach.useOption.${key}`)])) } : null,
      once: carrier?.setUses && carrier.activationKind?.() === "once" ? { label: loc("reach.usesLabel"), checked: carrier.usesNamed?.() === true, tip: loc("reach.usesTip") } : null,
      mode: { label: loc("reach.modeLabel"), value: shown.engaged ? "engaged" : "distance", choices: { distance: loc("reach.modeOption.distance"), engaged: loc("reach.modeOption.engaged") } },
      figure: { label: loc("reach.radiusLabel"), hint: loc("reach.radiusHint"), text: !face ? "" : face.engaged ? loc("reach.adjacent") : face.radius === null ? "" : `${face.radius}′`, tip: face?.tip ?? "", page: face && !face.engaged ? face.page : "" },
      side: { label: loc("reach.sideLabel"), value: shown.side, choices: Object.fromEntries(Object.keys(SIDE_OPTIONS).map((key) => [key, loc(`reach.sideOption.${key}`)])) },
      picks: [pick("kinds"), pick("exceptKinds")],
      unit: unit ? { label: loc("reach.unitLabel"), text: unit, tip: face?.page ?? "" } : null,
      show: { label: loc("reach.showLabel"), checked: shown.showReach, hint: loc(use === "always" ? "reach.ringHintAlways" : "reach.ringHint") },
    };
  }

  /**
   * The lookups a creature's name is read through: the document or index row a
   * uuid names, else the creature's index row by its cookbook id. No document is
   * loaded, and this window redraws once when an index read the lookup started
   * lands. Of several copies, the one this seat opens is named.
   */
  #creatureLookups() {
    const rowOf = (type, id, prefer) => cookbookRow(type, id, { redraw: this, prefer });
    const opens = (creature) => creatureOpens(creature, game.user, { packOf: worldPackOf });
    return { fromUuidSync: (uuid) => fromUuidSync(uuid), byCookbookId: creatureByStamp(rowOf, (id) => game.actors?.get(id) ?? null, opens) };
  }

  /**
   * One line per creature of the open row's list, as this seat reads it. A row
   * that names no creature reads as the empty list does and keeps its Number
   * box; Remove is offered on a line that names a creature and on any line of
   * a list of more than one.
   */
  #creatureLines(cite) {
    const rows = this.store.read();
    const list = summonListOf(rows, this.index);
    const lookups = this.#creatureLookups();
    const seat = { resolve: (ref) => resolveCreature(ref, lookups), user: game.user, packOf: worldPackOf, neutral: game.i18n.localize("ACKS-LIB.summons.neutral") };
    const from = (source) => {
      if (source?.kind === "pack") return game.packs?.get?.(source.pack)?.title ?? source.pack;
      if (source?.kind === "world") return loc("worldActor");
      return source?.kind === "unknown" ? loc("refUnknown") : "";
    };
    return list.map((at) => {
      const row = rows[at];
      const seen = creatureView(row, seat);
      const label = seen.blank ? loc("noCreature") : seen.label;
      return {
        index: at,
        blank: seen.blank,
        label,
        source: from(seen.source),
        note: seen.opens ? "" : game.i18n.localize("ACKS-LIB.summons.refused.unreadable"),
        amount: row.amount ?? "",
        tip: amountTip(row, { cite, say: loc }),
        amountAria: loc("amountOf", { name: label }),
        removeAria: loc("remove", { name: label }),
        removable: !seen.blank || list.length > 1,
      };
    });
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    keyboardTabs(element);
    wireRungs(this, element);
    bindSpellSocket(element, this.store, (change) => this.#apply(change));
    for (const group of element.querySelectorAll("[data-acks-extras-ref-drop]")) {
      group.addEventListener("dragover", (event) => event.preventDefault());
      group.addEventListener("drop", (event) => this.#onDropRef(event, group));
    }
    for (const list of element.querySelectorAll("[data-acks-extras-summon-list]")) this.#wireCreatureList(list);
  }

  /**
   * The creature list's listeners. Its block is replaced on every render, so
   * binding on it never stacks. Enter in the uuid box adds and never submits.
   */
  #wireCreatureList(list) {
    list.addEventListener("dragover", (event) => event.preventDefault());
    list.addEventListener("drop", (event) => this.#onDropCreature(event));
    list.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !event.target?.matches?.("[data-summon-add]")) return;
      event.preventDefault();
      return this.#addTyped();
    });
    writeOnChange(list, (field) => this.#writeAmount(field));
  }

  /**
   * An Actor or a Token dropped on the list is added as a creature, as the
   * cast window reads a drop on its summon band: an unlinked token's creature
   * is its base actor, and only a creature type a summon is made from, or a
   * family, is taken. A creature this seat cannot open is listed under the
   * neutral label and refused at the cast, so no ownership check is made here.
   */
  async #onDropCreature(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (!data?.uuid || (data.type !== "Actor" && data.type !== "Token")) return;
    const found = await fromUuid(data.uuid).catch(() => null);
    const actor = data.type === "Token" ? (found?.actorLink ? found.actor : (found?.baseActor ?? found?.actor ?? null)) : found;
    if (!actor) return;
    if (actor.documentName !== "Actor" || ![...SUMMON_SOURCE_TYPES, TEMPLATE_TYPE].includes(actor.type)) {
      notifyGuidance("warn", game.i18n.localize("ACKS-LIB.summons.refused.badSource"));
      return;
    }
    await this.#addCreature(actor.uuid);
  }

  /** Add what the uuid box holds. */
  async #addTyped() {
    const box = this.element?.querySelector?.("[data-summon-add]");
    await this.#addCreature(box?.value ?? "");
  }

  /**
   * The typed figure of every Number box laid over its row, in `rows`: one
   * write then carries them with the change a press makes.
   * @returns {boolean} whether a row changed
   */
  #takeAmounts(rows) {
    let changed = false;
    for (const box of this.element?.querySelectorAll?.("[data-summon-amount]") ?? []) {
      const row = rows[Number(box.dataset.index)];
      const amount = amountFromBox(box.value);
      if (amount === undefined || row?.type !== "summon" || storedAmount(row.amount) === amount) continue;
      rows[Number(box.dataset.index)] = mergeRowEdit(row, { amount });
      changed = true;
    }
    return changed;
  }

  /**
   * Mark every Number box as written by the press that is about to write the
   * rows, before its first await: the write a box's own change event holds runs
   * on the next task and must find it taken.
   */
  #markTaken() {
    for (const box of this.element?.querySelectorAll?.("[data-summon-amount]") ?? []) taken.add(box);
  }

  /**
   * Write the figure a Number box changed to its own row. A box a write has
   * taken, or one in a window that has closed, writes nothing: its row index
   * may mean another row by now. A box left behind by a redraw writes what it
   * holds, since the redraw changed no index.
   */
  async #writeAmount(field) {
    if (this.#gone || taken.has(field) || !field?.matches?.("[data-summon-amount]")) return;
    const rows = this.store.read();
    const at = Number(field.dataset.index);
    const amount = amountFromBox(field.value);
    const row = rows[at];
    if (amount === undefined || row?.type !== "summon" || storedAmount(row.amount) === amount) return;
    rows[at] = mergeRowEdit(row, { amount });
    await this.store.write(rows);
    this.render();
  }

  /**
   * Add a creature to the list: the rows change, every editor on the store
   * closes, and this row opens again at its index. A blank or repeated ref adds
   * nothing, and a Number box typed into meanwhile is still written.
   */
  async #addCreature(ref) {
    const rows = this.store.read();
    const typed = this.#takeAmounts(rows);
    const out = addSummonCreature(rows, this.index, ref, { newKey: () => `_${foundry.utils.randomID(8)}` });
    if (!out.added && !typed) return;
    this.#markTaken();
    if (!out.added) {
      await this.store.write(rows);
      this.render();
      return;
    }
    await this.#rewrite(out.rows, out.index);
  }

  /**
   * Write a changed row list, close the store's editors (their indexes are
   * stale) and open this row at its new place. With `carry`, the rungs drafted
   * here and not yet saved are handed to the window that opens, still unsaved;
   * the caller passes false where the window opens on another row.
   */
  async #rewrite(rows, index, options, { carry = true } = {}) {
    const { store } = this;
    const rungs = carry ? this.rungs.carry() : [];
    await closeEffectEditors(store);
    await store.write(rows, options);
    openEffectEditor(store, index, { rungs });
  }

  static async #onSummonAdd() {
    await this.#addTyped();
  }

  /** Remove a line from the list; the row that went is handed to the store, so a register's row is retired. */
  static async #onSummonRemove(event, target) {
    const rows = this.store.read();
    const typed = this.#takeAmounts(rows);
    const out = removeSummonCreature(rows, this.index, Number(target.dataset.index));
    if (out.rows === rows && !typed) return;
    this.#markTaken();
    if (out.rows === rows) {
      await this.store.write(rows);
      this.render();
      return;
    }
    // The open row itself went where the removed row is the one this window holds: the window then opens on another row, and the drafts go with the row they were made on.
    const sameRow = !out.removed || Number(target.dataset.index) !== this.index;
    await this.#rewrite(out.rows, out.index, out.removed ? { removed: out.removed } : undefined, { carry: sameRow });
  }

  /** A dropped Actor becomes the row's creature, by uuid; anything else is ignored. */
  async #onDropRef(event, group) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Actor" || !data.uuid) return;
    const input = group.querySelector('input[name="ref"]');
    if (!input) return;
    input.value = data.uuid;
    await this.#apply();
  }

  /** The window's fields as a row fragment: sets and lists as arrays, everything else as typed. */
  #fromForm() {
    const form = this.element;
    if (!form) return null;
    const data = foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(form).object);
    for (const name of SET_FIELDS) {
      const v = data[name];
      if (v && typeof v === "object" && !Array.isArray(v)) {
        data[name] = Object.entries(v)
          .filter(([, on]) => on === true)
          .map(([key]) => key);
      }
    }
    for (const name of LIST_FIELDS) {
      const typed = foundry.utils.getProperty(data, INPUT_NAMES[name] ?? name);
      if (typeof typed === "string") foundry.utils.setProperty(data, name, typed.split(",").map((s) => s.trim()).filter(Boolean));
    }
    splitBranchKinds(data.anyOf);
    // The reach group's two kind picks are sets one level down.
    for (const name of ["kinds", "exceptKinds"]) {
      const v = data.reach?.[name];
      if (v && typeof v === "object" && !Array.isArray(v)) {
        data.reach[name] = Object.entries(v)
          .filter(([, on]) => on === true)
          .map(([key]) => key);
      }
    }
    return data;
  }

  /**
   * Write the item's use where the group's select differs from the kind the
   * item stores, through the store's carrier and only for a seat the store lets
   * write: Used up keeps a stored once, fuse or consume and otherwise writes
   * once, and Always on removes the activation (`useKindFor`). The select
   * carries no `name`, so the form never submits it: the item's use is not a
   * row edit, and a change of it leaves the row, and its importer mark, as it was.
   * @param {string} option the select's value
   */
  async #applyUse(option) {
    const { carrier } = this.store;
    // A raised item's use is left alone: changing it would strand the Region it raised.
    if (this.#gone || !USE_OPTIONS.includes(option) || typeof carrier?.setActivation !== "function" || this.store.editable?.() !== true || carrier.raised?.() === true) return;
    const stored = carrier.activationKind();
    if (useOptionOf(stored) !== option) await carrier.setActivation(useKindFor(option, stored));
    this.render();
  }

  /**
   * Write the once-only tick through the store's carrier: the item's `uses`
   * stored where ticked and removed where not, only for a seat the store lets
   * write and only while the item's stored kind, read again here, is `once`.
   * Another kind's `uses` (a consume item's swig reference) is not this box's
   * to write. The box carries no `name`, so the row is never written for it.
   * @param {boolean} checked the box's state
   */
  async #applyUses(checked) {
    const { carrier } = this.store;
    if (this.#gone || typeof carrier?.setUses !== "function" || this.store.editable?.() !== true || carrier.activationKind?.() !== "once") return;
    if (carrier.usesNamed?.() !== checked) await carrier.setUses(checked);
    this.render();
  }

  /**
   * The row an edit makes in this window's store (`mergeRowEdit`, `withRowDefaults`).
   * @param {object} current
   * @param {object} form
   */
  #edited(current, form) {
    return withRowDefaults(mergeRowEdit(current, form), String(this.store.domain ?? ""));
  }

  /**
   * Write the window's current state back to the row and re-render. The
   * fields not on screen keep what the row holds — switching kinds costs
   * nothing that was typed under the previous one.
   */
  async #apply(patch = {}) {
    const rows = this.store.read();
    const current = rows[this.index];
    if (!current) return this.close();
    rows[this.index] = this.#edited(current, { ...this.#fromForm(), ...patch });
    await this.store.write(rows);
    this.render();
  }

  static async #onChange() {
    await this.#apply();
  }

  /**
   * A kind button of a level-value figure: applies the kind at once, as any
   * other field does, and drops the figure's drafted rungs, since the figure
   * is no longer the ladder they were drafted for. A store its user cannot
   * write refuses the switch where it would move a figure on or off the
   * invocation scale.
   */
  static async #onFigureKind(event, target) {
    const field = target.dataset.field;
    const kind = target.dataset.kind;
    if (!LEVEL_VALUE_FIELDS.has(field) || !kind) return;
    const { store, index, rungs } = /** @type {RowWindow} */ (/** @type {unknown} */ (this));
    if (!kindAllowed(store.read()[index]?.[field], kind, rungs.editable())) return;
    const form = /** @type {Record<string, object>} */ (this.#fromForm() ?? {});
    rungs.discard([field]);
    await this.#apply({ [field]: { ...form[field], kind } });
  }

  /**
   * Add a rung to a level table, a step past its last, or remove the one pressed; the fields on screen are written with it.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onTableRung(_event, target) {
    const { field = "", index } = target.dataset;
    if (LEVEL_VALUE_FIELDS.has(field)) await this.#apply(steppedTable(this, this.#fromForm(), field, index));
  }

  /**
   * Add a blank branch to the row's `anyOf`, or remove the one pressed; the fields on screen are written with it.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onBranch(_event, target) {
    await writeBranches(this, this.#fromForm(), target.dataset.index);
  }

  /** The page the store cites for the row, for a rung's tooltip. */
  rungCite() {
    return citeOfStore(this.store);
  }

  /** Redraw the body and the footer from the drafts. */
  rungRedraw() {
    this.render();
  }

  /**
   * Write every changed ladder of the row through the store in one write, as
   * any edit of the row is (`mergeRowEdit`, then `store.write`).
   * @param {Record<string, object>} values the level values, by field
   */
  async rungWrite(values) {
    const rows = this.store.read();
    const current = rows[this.index];
    if (!current) return;
    rows[this.index] = this.#edited(current, values);
    await this.store.write(rows);
  }
}

/* -------------------------------------------- */

/** Every open row editor on one store. */
function editorsOn(storeKey) {
  return [...EffectRowEditor.instances()].filter((app) => app.store?.key === storeKey);
}

/**
 * Open (or focus) the editor for one row of a store. `rungs` is what a closed
 * editor's drafts carried (`RungDrafts#carry`): a new window takes them up
 * unsaved, and a window already open keeps its own.
 */
export function openEffectEditor(store, index, { rungs = [] } = {}) {
  const existing = editorsOn(store.key).find((app) => app.index === index);
  if (existing) {
    existing.bringToFront?.();
    return existing;
  }
  const editor = new EffectRowEditor({ store, index });
  editor.rungs.adopt(rungs);
  editor.render(true);
  return editor;
}

/**
 * Close every editor on a store — after a delete or a reorder, no index it
 * holds is still true. Rungs drafted in a closed editor are dropped with it,
 * unless the caller carried them first (`RungDrafts#carry`).
 */
export async function closeEffectEditors(store) {
  await Promise.all(editorsOn(store.key).map((app) => app.close()));
}

/**
 * The sheet actions over one store of effect rows, mixed into a sheet's
 * `DEFAULT_OPTIONS.actions`. `storeOf(document)` returns the store for the
 * sheet's document; the template's controls carry `data-index`. A store's
 * `write(rows, {removed})` is told the row a delete took out, so a store that
 * keeps a register's rows can retire it.
 */
export function effectRowActions(storeOf) {
  async function effectAdd() {
    const store = storeOf(this.document);
    const rows = store.read();
    // A spell row carries a key a repair matches by; a Judge's starts with `_`, which no register key does.
    // A carried item's row carries one too: the runner finds a row, and the ring it raises, by its key.
    const key = `_${foundry.utils.randomID(8)}`;
    rows.push(store.domain === "spell" ? { key, type: "damage" } : store.domain === V.GEAR_DOMAIN ? { key, type: "modifier", ...ROW_DEFAULTS } : { type: "modifier", ...ROW_DEFAULTS });
    const written = (await store.write(rows)) ?? rows;
    openEffectEditor(store, written.length - 1);
  }
  function effectEdit(event, target) {
    openEffectEditor(storeOf(this.document), Number(target.dataset.index));
  }
  async function effectDelete(event, target) {
    const store = storeOf(this.document);
    const index = Number(target.dataset.index);
    const rows = store.read();
    if (!(index >= 0 && index < rows.length)) return;
    const kind = V.EFFECT_TYPES[rows[index].type]?.label ?? rows[index].type ?? "";
    const ok = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("deleteTitle") },
      content: `<p>${foundry.utils.escapeHTML(loc("deleteConfirm", { kind }))}</p>`,
    });
    if (!ok) return;
    await closeEffectEditors(store);
    const [removed] = rows.splice(index, 1);
    await store.write(rows, { removed });
  }
  const move = (/** @type {object} */ document, /** @type {number} */ index, /** @type {number} */ delta) => {
    /** @type {Parameters<typeof moveEffectRow>[0]} */
    const store = storeOf(document);
    return moveEffectRow(store, index, index + delta);
  };
  function effectMoveUp(event, target) {
    return move(this.document, Number(target.dataset.index), -1);
  }
  function effectMoveDown(event, target) {
    return move(this.document, Number(target.dataset.index), 1);
  }
  return { effectAdd, effectEdit, effectDelete, effectMoveUp, effectMoveDown };
}
