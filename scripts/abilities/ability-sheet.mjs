/* global foundry, game */
/**
 * The ACKS Abilities sheet is built at ready as a SUBCLASS of the system's own
 * registered `ability` item sheet, so it inherits the header, description and
 * Active Effects tabs verbatim and adds one **Mechanics** tab for the extended
 * effect model (`flags["acks-extras"].extras`).
 *
 * NOTE the tab id is `mechanics`, not `effects` — the system already uses
 * `effects` for Foundry Active Effects, which are a different thing entirely.
 */
import { MODULE_ID, FLAG_EXTRAS } from "./constants.mjs";
import { definitionId } from "../lib/capabilities.mjs";
import { libraryRows, openPacks } from "../lib/library.mjs";
import AbilityExtras, { storedSelections } from "./ability-extras.mjs";
import { keyOf, rollsOf, scalesFor, measures, throwText, throwOutcome, labelOf, citeOf, autoText } from "./ability-rolls.mjs";
import { ladderRungs, classByKey, effectiveLevel } from "../classes/registry.mjs";
import { printedFrequencyText } from "../lib/magic-vocab.mjs";
import { PROGRESSION_CLASSES, levelFactorLabel, loadOpenVocab, nameWithSelections, ABILITY_CATEGORIES, capabilityForId, categoryOfRef, isCapabilityToken, VALUE_SCALES } from "../lib/vocab.mjs";
import { docOf, elementOf, unset } from "../lib/util.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";
import { modifierDisposition, isUnverified } from "../lib/typed-modifiers.mjs";
import { QUICK_EFFECT_ACTIONS, quickEffectStatus } from "./quick-effects.mjs";
import { ROLL_ACTIONS } from "./roll-editor.mjs";
import { effectRowActions } from "../lib/apps/effect-row-editor.mjs";
import { itemCarrier } from "../lib/gear-effect-rows.mjs";
import { LANGUAGE_ACTIONS, slotsOf, onDropLanguage } from "./language-slots.mjs";
import { filledLanguages } from "../classes/languages.mjs";
import { foldStrikeForm, strikeView, toggleStrike } from "../equipment/item-sheet/poison-fields.mjs";

/** Each typed-modifier disposition's chip label and tooltip, as lang keys. */
const DISPOSITION_KEYS = {
  standing: ["ACKS-ABILITIES.mech.disposition.standing", "ACKS-ABILITIES.mech.disposition.standingTip"],
  gated: ["ACKS-ABILITIES.mech.disposition.gated", "ACKS-ABILITIES.mech.disposition.gatedTip"],
  atRoll: ["ACKS-ABILITIES.mech.disposition.atRoll", "ACKS-ABILITIES.mech.disposition.atRollTip"],
  situational: ["ACKS-ABILITIES.mech.disposition.situational", "ACKS-ABILITIES.mech.disposition.situationalTip"],
  consumed: ["ACKS-ABILITIES.mech.disposition.consumed", "ACKS-ABILITIES.mech.disposition.consumedTip"],
  unsupported: ["ACKS-ABILITIES.mech.disposition.unsupported", "ACKS-ABILITIES.mech.disposition.unsupportedTip"],
};

/** A quick effect's state chip, as lang keys: its label and its tooltip. */
const QUICK_STATE_KEYS = {
  on: ["ACKS-ABILITIES.quick.on", "ACKS-ABILITIES.quick.onTip"],
  off: ["ACKS-ABILITIES.quick.off", "ACKS-ABILITIES.quick.offTip"],
  stale: ["ACKS-ABILITIES.quick.stale", "ACKS-ABILITIES.quick.staleTip"],
};

const T = `modules/${MODULE_ID}/templates/abilities`;

// The system's Active Effects partial. The one place the path is named: the
// mechanics part preloads it (a core rename fails at part load, loudly) and
// tab-mechanics.hbs receives it through context instead.
const CORE_EFFECTS_PARTIAL = "systems/acks/templates/items/v2/common/item-active-effects.hbs";

// The fields of what an ability forces, drawn as a weapon's sheet draws them.
const STRIKE_PARTIAL = `modules/${MODULE_ID}/templates/equipment/item-sheet/poison.hbs`;

/** The item flag holding how many languages the ability grants (read by `classes/languages.mjs`). */
const LANGUAGE_GRANT_FLAG = "languageGrant";

/**
 * What an ability provides, as the text its box holds and as named marks.
 * @param {unknown} provides the tokens it stores
 * @param {object} sheet the sheet a late name redraws
 */
function providedContext(provides, sheet) {
  const tokens = /** @type {string[]} */ (provides ?? []);
  return { providesCSV: tokens.join(", "), provides: tokens.map((token) => ({ token, label: capabilityLabel(token, sheet) })) };
}

/**
 * Settle the language-grant input in a submitted update. A whole number of one
 * or more is stored; a blank or non-positive entry removes the flag, so no 0
 * is stored for a blank field. A form that did not render the input leaves the
 * flag as it is.
 *
 * @param {object} submitData the expanded update the form produced; edited in place
 * @param {*} stored          the flag as the item holds it now
 * @returns {object} `submitData`
 */
export function settleLanguageGrant(submitData, stored) {
  const flags = submitData?.flags?.[MODULE_ID];
  if (!flags || !(LANGUAGE_GRANT_FLAG in flags)) return submitData;
  const n = Math.floor(Number(flags[LANGUAGE_GRANT_FLAG]));
  if (Number.isFinite(n) && n >= 1) flags[LANGUAGE_GRANT_FLAG] = n;
  else if (stored != null) flags[LANGUAGE_GRANT_FLAG] = unset();
  else delete flags[LANGUAGE_GRANT_FLAG];
  return submitData;
}

/** The name of the creature a companion slot points at, or "" when the pointer is empty or stale. */
function companionName(uuid) {
  return docOf(uuid)?.name ?? "";
}

/**
 * A `kw:` capability token as a reader names it: the name of the library
 * ability whose own definition id yields that capability (an alias is skipped,
 * since it shares its target's), else the token without its prefix. Display
 * only; the data keeps the token. Read off the index, so a shelf not yet
 * indexed answers the bare token and `redraw` re-renders once it lands.
 *
 * @param {string} token e.g. `kw:<slug>`
 * @param {Function|object|null} [redraw] the window to re-render when an index read lands (`libraryRows`)
 * @returns {string}
 */
export function capabilityLabel(token, redraw = null) {
  const want = String(token).toLowerCase();
  const [owner] = libraryRows(
    "Item",
    (row) => {
      const id = definitionId(row);
      return id && !row.flags?.[MODULE_ID]?.[FLAG_EXTRAS]?.aliasOf && capabilityForId(id) === want;
    },
    { redraw },
  );
  return owner?.name || String(token).replace(/^kw:/i, "");
}

/**
 * Turn the ability name typed for the entry this one shares its text with into that entry's definition id, in place: a
 * blank or a typed id stands, and a name the library lacks keeps what was stored.
 * @param {{aliasOf?: string}} raw
 * @param {{aliasOf?: string}} stored
 */
function settleAlias(raw, stored) {
  const typed = raw.aliasOf?.trim();
  if (!typed || typed.startsWith("def.")) return;
  const held = stored.aliasOf ?? "";
  /** @type {(Parameters<typeof definitionId>[0] & {type?: string, name?: string})[]} */
  const named = libraryRows("Item", (row) => row.type === "ability" && row.name === typed);
  raw.aliasOf = typed === refName(held) ? held : named.map((row) => definitionId(row)).find(Boolean) ?? held;
}

/**
 * The words of an ability category, the key itself where the vocabulary has none.
 * @param {string} category
 * @returns {string}
 */
function categoryLabel(category) {
  /** @type {Record<string, {label: string}>} */
  const known = ABILITY_CATEGORIES;
  return category in known ? known[category].label : category;
}

/**
 * A definition id ("def.power.longeval") shown as the ability's own name when
 * that ability is in the world. Display only: the data keeps the id, and the id
 * is returned whenever the referenced ability cannot be found. `redraw` is
 * the window to re-render when an index read the lookup started lands.
 */
function refName(ref, redraw = null) {
  if (!ref) return ref;
  if (isCapabilityToken(ref)) return capabilityLabel(ref, redraw);
  const category = categoryOfRef(String(ref));
  if (category !== null) return categoryLabel(category);
  // lib owns the provenance-flag read (and the importer's scope name with it);
  // it survives on the item whether or not the importer is active.
  const match = (i) => definitionId(i) === ref;
  // The library — the sidebar plus the importer's own pack — answers almost
  // every ref, read off the index.
  const [row] = libraryRows("Item", match, { redraw });
  if (row) return row.name;
  // Any OTHER Item pack a world happens to hold, for a ref pointing outside
  // the library. Only already-loaded packs are searched: this is a synchronous
  // render path and must not await; an unopened pack falls back to the id.
  for (const pack of openPacks("Item")) {
    const hit = pack.contents?.find?.(match);
    if (hit) return hit.name;
  }
  return ref;
}

/** True when breakpoints step one level at a time, long enough to render as a table rather than inline. */
function isDenseLadder(bp) {
  if (!bp || bp.length < 4) return false;
  return bp.every((b, i) => i === 0 || b.atLevel === bp[i - 1].atLevel + 1);
}

/** A class key as a name: the world's document for it, then the chassis vocabulary, then the key itself. */
function className(key, redraw = undefined) {
  if (!key) return "";
  try {
    return classByKey(key, redraw ?? undefined)?.name || PROGRESSION_CLASSES?.[key]?.label || key;
  } catch {
    return PROGRESSION_CLASSES?.[key]?.label || key;
  }
}

/**
 * The chip naming the one throw an effect row is scoped to (`appliesToRoll`),
 * by the label the ability's Rolls tab shows for it, or by its key where the
 * ability holds no such throw; null for an unscoped row.
 *
 * @param {object} e the effect row
 * @param {object[]} rolls the ability's own throws, in Rolls-tab order
 * @returns {{label: string, tip: string}|null}
 */
export function rollScopeChip(e, rolls) {
  if (!e?.appliesToRoll) return null;
  const i = (rolls ?? []).findIndex((r, ri) => keyOf(r, ri) === e.appliesToRoll);
  const roll = i !== -1 ? labelOf(rolls[i]) : e.appliesToRoll;
  return {
    label: game.i18n.format("ACKS-ABILITIES.mech.appliesToRoll", { roll }),
    tip: game.i18n.format("ACKS-ABILITIES.mech.appliesToRollTip", { roll }),
  };
}

/**
 * The natural faces a band names, or that it names none.
 * @param {number} max
 * @returns {string}
 */
function naturalWords(max) {
  if (max < 1) return game.i18n.localize("ACKS-ABILITIES.outcome.never");
  return `natural ${max === 1 ? "1" : `1–${max}`}`;
}

/**
 * How many ranks a capability row says it is worth, "" where it states none.
 * @param {unknown} row
 */
function ranksFace(row) {
  const ranks = isRecord(row) ? Number(row["amount"]) : 0;
  return ranks > 0 ? game.i18n.format("ACKS-ABILITIES.mech.ranksWorth", { ranks: String(ranks) }) : "";
}

/** @typedef {{kind?: string, on?: string}} ScaleValue a LevelValue read off a scale */

/**
 * The name of the scale a value is read off.
 * @param {unknown} value a `ScaleValue`
 * @returns {string}
 */
function scaleName(value) {
  const { on = "" } = /** @type {ScaleValue} */ (value);
  return Object.hasOwn(VALUE_SCALES, on) ? String(VALUE_SCALES[on]?.label) : on;
}

/**
 * The scale itself as a value's face, null for any other shape.
 * @param {unknown} value a `ScaleValue`
 * @returns {string | null}
 */
const wholeScale = (value) => (/** @type {ScaleValue} */ (value).kind === "scale" ? scaleName(value) : null);

/**
 * Human-readable one-liner for an effect row: `{kind, text}`. `redraw` is the
 * window to re-render when a ref's name is read off a shelf's index that lands late.
 */
export function describeEffect(e, V, redraw = null) {
  const label = (enumObj, key) => enumObj?.[key]?.label ?? key ?? "";
  // A printed frequency shows the words the importer read; any other, its label.
  const frequencyFace = (row) => printedFrequencyText(row.frequency, row.frequencyText) || label(V.SPELL_LIKE_FREQ, row.frequency);
  const lv = (v) => {
    if (!v) return null;
    if (v.kind === "perLevel" && v.base != null) {
      // `base === per` is the "N per level" shape (value = N × level): shown
      // as the rate and its rounding, not the raw per-level fraction.
      const rounding = v.round ? ` ${label(V.VALUE_ROUNDING, v.round).toLowerCase()}` : "";
      if (v.on === "rank") return `${v.base} per copy${rounding}`;
      if (v.base === v.per) return `${v.base}/level${rounding}`;
      return `${v.base} (${v.per >= 0 ? "+" : ""}${v.per}/level)${rounding}`;
    }
    if (v.kind === "breakpoints" && v.breakpoints?.length) {
      // A per-level ladder spanning every level is summarised as a range here;
      // the row renders the full table underneath.
      if (isDenseLadder(v.breakpoints)) {
        const first = v.breakpoints[0];
        const last = v.breakpoints.at(-1);
        return `${first.value}+ at ${Number(first.atLevel).ordinalString()} to ${last.value}+ at ${Number(last.atLevel).ordinalString()}`;
      }
      return v.breakpoints.map((b) => `${b.value} @${b.atLevel}`).join(", ");
    }
    // A conditional ladder reads off a scale rather than level, so name it.
    if (v.kind === "conditional" && v.breakpoints?.length) {
      const scale = scaleName(v);
      return v.breakpoints.map((b) => `${b.value} @${scale} ${b.atLevel}+`).join(", ");
    }
    return wholeScale(v) ?? v.flat ?? null;
  };
  const n = lv(e.value);
  // Not lib's `signed`: an absent figure is "" and a negative keeps the ASCII hyphen of the row's plain-text summary.
  const signed = (x) => (x == null ? "" : `${x >= 0 || typeof x === "string" ? "+" : ""}${x}`);
  const refs = (a) => (a ?? []).map((ref) => refName(ref, redraw)).join(", ");
  // A row's condition, after its face, for the kinds whose face is not built around it.
  const withCondition = (text) => (e.condition ? `${text} (${e.condition})` : text);

  switch (e.type) {
    case "modifier": {
      // A situational modifier states its condition rather than a bare number.
      // The subject leads the line when the roll is not the character's own.
      const subject = e.appliesTo && e.appliesTo !== "self" ? `${label(V.EFFECT_SUBJECTS, e.appliesTo)}: ` : "";
      const qual = [e.forWhat, e.condition, e.mode === "replace" ? "replaces the default" : "", e.mode === "set" ? "does not apply" : ""]
        .filter(Boolean).join("; ");
      const amount = e.mode === "set" ? "" : ` ${signed(n)}`;
      return { kind: label(V.EFFECT_TYPES, e.type), text: `${subject}${label(V.MODIFIER_TARGETS, e.target)}${amount}${qual ? ` (${qual})` : ""}` };
    }
    case "attributeSubstitution": {
      // Which score feeds the roll, not how much it adds — so there is no
      // number to show, and a row that tried to print one would be wrong for
      // every character.
      const qual = [e.condition, e.notStacksWith?.length ? `does not stack with ${refs(e.notStacksWith)}` : ""]
        .filter(Boolean).join("; ");
      return {
        kind: label(V.EFFECT_TYPES, e.type),
        text: `${label(V.ATTRIBUTES, e.attribute)} instead of ${label(V.ATTRIBUTES, e.insteadOf)} on ${label(V.MODIFIER_TARGETS, e.target)}${qual ? ` (${qual})` : ""}`,
      };
    }
    case "conditionRemove": {
      const subject = e.appliesTo && e.appliesTo !== "self" ? `${label(V.EFFECT_SUBJECTS, e.appliesTo)}: ` : "";
      const conds = [...(e.conditions ?? [])].map((c) => label(V.CONDITION_KEYS, c)).join(", ");
      return {
        kind: label(V.EFFECT_TYPES, e.type),
        text: `${subject}cures ${conds || "—"}${e.condition ? ` (${e.condition})` : ""}`,
      };
    }
    case "throw": {
      // A dense-ladder summary already reads "19+ at 1st to …" — appending the
      // target-number "+" to that would double it.
      const span = isDenseLadder(e.value?.breakpoints);
      return { kind: label(V.EFFECT_TYPES, e.type), text: `${e.forWhat ? `${e.forWhat} ` : ""}throw ${n}${span ? "" : "+"}` };
    }
    case "progressionAs":
      // The class may be one the WORLD publishes rather than a chassis, so it is
      // named by its document before falling back to the chassis vocabulary.
      return {
        kind: label(V.EFFECT_TYPES, e.type),
        text: [className(e.as, redraw), levelFactorLabel(e)].filter(Boolean).join(" — "),
      };
    case "proficiencyGrant":
      return { kind: label(V.EFFECT_TYPES, e.type), text: `${label(V.PROFICIENCY_DOMAINS, e.domain)} — ${label(V.PROFICIENCY_BREADTH, e.breadth)}${e.group ? ` (${e.group})` : ""}` };
    case "limitation":
      return { kind: label(V.EFFECT_TYPES, e.type), text: e.restriction ? withCondition(e.restriction) : e.condition || "—" };
    case "outcome": {
      // The trigger phrase leads with its number; one not yet materialized
      // (bookless seat) reads as undecidable, not absent.
      const when
        = e.trigger === "naturalBand"
          ? Number.isFinite(e.naturalMax)
            ? naturalWords(Number(e.naturalMax))
            : "natural roll in a band (number not materialized)"
          : e.trigger === "belowFraction"
            ? Number.isFinite(e.belowFraction)
              ? `result below ${e.belowFraction === 0.5 ? "half" : e.belowFraction} the target`
              : "result below a fraction of the target (number not materialized)"
            : e.trigger === "failure"
              ? "on failure"
              : label(V.OUTCOME_TRIGGERS, e.trigger);
      const qual = [e.condition, e.note].filter(Boolean).join("; ");
      return {
        kind: label(V.EFFECT_TYPES, e.type),
        text: `${when}: ${e.consequence || "—"}${qual ? ` (${qual})` : ""}`,
      };
    }
    case "requires":
    case "grants":
      return { kind: label(V.EFFECT_TYPES, e.type), text: `${refs(e.refs) || refName(e.ref, redraw)}${e.choose ? ` (choose ${e.choose})` : ""}` };
    case "modifies": {
      // Target, figure and mode print only where the row carries them; a row
      // that names only what it modifies reads as that name alone.
      const detail = [e.target ? label(V.MODIFIER_TARGETS, e.target) : "", signed(n)].filter(Boolean).join(" ");
      const mode = e.mode ? ` (${label(V.EFFECT_MODES, e.mode)})` : "";
      return {
        kind: label(V.EFFECT_TYPES, e.type),
        text: `${refs(e.refs) || refName(e.ref, redraw)}${detail ? `: ${detail}` : ""}${mode}`,
      };
    }
    case "spellLike":
      return { kind: label(V.EFFECT_TYPES, e.type), text: [e.spell, frequencyFace(e)].filter(Boolean).join(" — ") };
    case "sense":
      return { kind: label(V.EFFECT_TYPES, e.type), text: withCondition(`${label(V.SENSE_TYPES, e.sense) || e.vision}${e.range ? ` ${e.range}'` : ""}`) };
    case "movement":
      return { kind: label(V.EFFECT_TYPES, e.type), text: `${label(V.MOVEMENT_TYPES, e.movementMode)}${n != null ? ` ${n}'` : ""}` };
    case "spellcastingMod":
      return {
        kind: label(V.EFFECT_TYPES, e.type),
        // No `savePenalty`: effectField declares none. A save penalty an
        // ability imposes on its targets is a `modifier` with
        // `appliesTo: "opponent"`.
        text: [e.school, e.casterLevelDelta ? `${signed(e.casterLevelDelta)} caster levels` : ""]
          .filter(Boolean).join(", ") || "—",
      };
    case "resource": {
      const row = /** @type {{action?: string, resource?: string, amount?: number | string, target?: string, roll?: string}} */ (e);
      const buys = row.roll ? ` · ${label(V.MODIFIER_TARGETS, row.target)} ${row.roll}` : "";
      return { kind: label(V.EFFECT_TYPES, e.type), text: `${row.action || ""} ${label(V.RESOURCE_KINDS, row.resource)}${row.amount ? ` ×${row.amount}` : ""}${buys}`.trim() };
    }
    case "economic":
      return { kind: label(V.EFFECT_TYPES, e.type), text: `${e.amount ?? ""}${e.unit || ""}${e.period ? ` per ${e.period}` : ""}`.trim() || "—" };
    case "reroll": {
      const total = V.rerollTotal?.(e) ?? 2;
      const what = e.forWhat || label(V.MODIFIER_TARGETS, e.target) || "the roll";
      return { kind: label(V.EFFECT_TYPES, e.type), text: withCondition(`${what} ${total}× — ${label(V.REROLL_KEEP, e.keep) || "Keep the Better"}`) };
    }
    case "companion": {
      // The slot exists whether or not a creature fills it: a filled slot names
      // the creature; an unfilled one shows its note as a label.
      const bound = companionName(e.actorUuid);
      const who = bound || e.note || refName(e.ref, redraw) || "creature";
      const state = e.actorUuid ? "" : ` ${game.i18n.localize(e.ref ? "ACKS-ABILITIES.companion.notLoaded" : "ACKS-ABILITIES.companion.notChosen")}`;
      return { kind: label(V.EFFECT_TYPES, e.type), text: withCondition(`${e.amount > 1 ? `${e.amount}× ` : ""}${who}${state}`) };
    }
    case "capability":
      return { kind: label(V.EFFECT_TYPES, e.type), text: withCondition(ranksFace(e) || frequencyFace(e) || e.note || "see description") };
    default:
      // An immunity, resistance or susceptibility row may hold both: the note
      // names what it covers and the condition when it holds.
      return { kind: label(V.EFFECT_TYPES, e.type), text: e.note ? withCondition(e.note) : e.condition || "—" };
  }
}

/**
 * The name a save writes for an ability's picks: the base name carrying them
 * (`nameWithSelections`), or null to leave the name as it is. A save with no
 * picks before and none after leaves it alone, so a name that merely ends in a
 * parenthetical is not stripped; clearing stored picks does strip the suffix
 * they put there.
 *
 * @param {string} name the name the form submits
 * @param {string[]} stored the picks the item stores now
 * @param {string[]} picks the picks the form saves
 * @param {object} vocab the ability's pick vocabulary
 * @returns {string|null}
 */
export function nameForSelections(name, stored, picks, vocab) {
  if (!stored.length && !picks.length) return null;
  return nameWithSelections(name, picks, vocab) || null;
}

/**
 * The store the effect-row editor writes an ability's rows through: the
 * stored `extras.effects` flag, read and written whole and uncoerced, so a row
 * the window did not touch is written back exactly as it was stored. The
 * `carrier` is the reach group's door to the item's own `itemRun.activation`.
 * @param {Item} item
 * @returns {{key: string, label: string, domain: string, carrier: object, read: Function, write: Function, editable: Function}}
 *   `editable()` answers whether this user may write the item: its pack is not
 *   locked and the user owns it.
 */
export function abilityEffectStore(item) {
  const path = `flags.${MODULE_ID}.${FLAG_EXTRAS}.effects`;
  return {
    key: `${item.uuid}:${FLAG_EXTRAS}.effects`,
    label: item.name,
    domain: "ability",
    carrier: itemCarrier(item),
    editable: () => !item.compendium?.locked && item.isOwner === true,
    read: () => foundry.utils.deepClone(item.getFlag(MODULE_ID, FLAG_EXTRAS)?.effects ?? []),
    write: async (rows) => {
      await item.update({ [path]: rows });
      return rows;
    },
  };
}

/**
 * @param {typeof foundry.applications.api.ApplicationV2} Base the system's ability sheet class
 */
export function createAbilitySheet(Base) {
  const P = Base.PARTS ?? {};
  // FIVE TABS, and each kind of thing lives on exactly one of them:
  //   description  what the ability is — prose, citation, and the properties
  //                that are not rolls (requirements, type, favourite)
  //   rolls        every throw it offers
  //   mechanics    everything that changes the game without being rolled — the
  //                extended effect model AND Foundry's Active Effects
  //   classification  its kind and its picks
  //   record       what it provides, and where its entry stands
  //
  // The system's own `effects` part is folded into mechanics (see
  // docs/abilities/DECISIONS.md, "Active Effects live on the Mechanics tab").
  // Core's description part is reused as-is — only the details partial inside
  // it is swapped (see _prepareDescriptionContext).
  const parts = { header: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` }, tabs: P.tabs };
  if (P.description) parts.description = P.description;
  parts.rolls = { template: `${T}/tab-rolls.hbs`, templates: [STRIKE_PARTIAL], scrollable: [".acks-abilities-roll-list"] };
  parts.mechanics = { template: `${T}/tab-mechanics.hbs`, templates: [CORE_EFFECTS_PARTIAL], scrollable: [""] };
  parts.classification = { template: `${T}/tab-classification.hbs`, scrollable: [""] };
  parts.record = { template: `${T}/tab-record.hbs`, scrollable: [""] };

  const tabList = [];
  if (P.description) tabList.push({ id: "description", icon: "fa-solid fa-scroll", label: "ACKS.category.description" });
  tabList.push({ id: "rolls", icon: "fa-solid fa-dice-d20", label: "ACKS-ABILITIES.tab.rolls" });
  tabList.push({ id: "mechanics", icon: "fa-solid fa-gears", label: "ACKS-ABILITIES.tab.mechanics" });
  tabList.push({ id: "classification", icon: "fa-solid fa-tag", label: "ACKS-ABILITIES.mech.classification" });
  tabList.push({ id: "record", icon: "fa-solid fa-file-lines", label: "ACKS-ABILITIES.tab.record" });

  const EFFECT_ACTIONS = effectRowActions(abilityEffectStore);

  return class AcksAbilitySheet extends Base {
    static DEFAULT_OPTIONS = {
      classes: ["acks-ui", "acks", "acks2", "item-v2", "acks-extras", "acks-extras-scroll", "acks-extras-win--board", "acks-extras-least--page"],
      actions: { ...ROLL_ACTIONS, ...LANGUAGE_ACTIONS, ...QUICK_EFFECT_ACTIONS, ...EFFECT_ACTIONS, toggleStrike() { return toggleStrike(this.item); } },
      dragDrop: [{ dropSelector: ".acks-abilities-languages" }],
    };

    static PARTS = parts;
    static TABS = { primary: { tabs: tabList, initial: tabList[0].id } };

    tabGroups = { primary: tabList[0].id };

    /** @override Core's href-less tab anchors take no focus, so each draw puts the tab bar in the keyboard's reach. */
    async _onRender(context, options) {
      await super._onRender(context, options);
      keyboardTabs(this.element);
    }

    /** @override */
    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const V = globalThis.acksExtras?.lib?.vocab ?? {};
      const extras = AbilityExtras.fromItem(this.item);
      context.extras = extras;
      context.x = `flags.${MODULE_ID}.${FLAG_EXTRAS}`;
      // The language-grant field sits beside the extras, not inside them: the
      // grant is read straight off the flag by the class feature. Blank when
      // the flag is absent; its tooltip names the page the item was imported
      // from where it carries a cite, and the field alone otherwise.
      const grant = this.item.getFlag?.(MODULE_ID, LANGUAGE_GRANT_FLAG);
      const cite = citeOf(this.item);
      context.languageGrant = {
        name: `flags.${MODULE_ID}.${LANGUAGE_GRANT_FLAG}`,
        value: Number(grant) > 0 ? grant : "",
        tip: cite
          ? game.i18n.format("ACKS-ABILITIES.mech.languageGrantCiteTip", { cite })
          : game.i18n.localize("ACKS-ABILITIES.mech.languageGrantTip"),
      };
      // The count shows for a repeatable ability, and for any count above 1 —
      // including on a non-repeatable ability, where it is a data fault and is
      // drawn as one (`qtyConflict`).
      context.showQty = Boolean(extras.repeatable) || Number(extras.qty) > 1;
      context.qtyConflict = !extras.repeatable && Number(extras.qty) > 1;
      // A checkbox per canonical pick (lib's selection vocabulary), the
      // comma-separated line as fallback for picks the vocabulary does not
      // name. Matched with case and punctuation folded. Boxes come from
      // selectionOptions(), never Object.entries (a vocabulary's meta keys are
      // not picks). The form shows the STORED picks only: a name's "(X)" is
      // read by consumers at use (`selectionsOf`), and seeding the form from it
      // would save it back as a pick.
      const picks = storedSelections(this.item);
      await loadOpenVocab(this.item);
      const vocab = V.selectionVocabFor?.(this.item, extras.category) ?? null;
      const matched = new Set();
      context.selectionOptions = vocab
        ? (V.selectionOptions?.(vocab) ?? Object.entries(vocab)).map(([key, def]) => {
            const hit = picks.find((p) => V.matchSelectionKey?.(vocab, p) === key);
            if (hit) matched.add(hit);
            return { key, label: def.label, checked: Boolean(hit) };
          })
        : [];
      context.selectionsCSV = picks.filter((p) => !matched.has(p)).join(", ");
      // A weapon proficiency's boxes are grant tokens, and its line may hold
      // single weapons a box would widen — the hint beside them says which is
      // which.
      context.weaponPicks = extras.category === "weaponProficiency" && context.selectionOptions.length > 0;
      context.choices = {
        category: V.choicesOf?.(V.ABILITY_CATEGORIES ?? {}) ?? {},
        effectsFrom: Object.fromEntries(["recipe", "scan"].map((k) => [k, game.i18n.localize(`ACKS-ABILITIES.mech.effectsFromKind.${k}`)])),
      };
      // A modifier row says what the sheet does with it (applied, applied
      // behind a gate, left to the roll, situational, read by another
      // feature, not applied) and, when the vocabulary scan wrote it, that no
      // extraction has checked it against the page.
      const unverified = isUnverified(this.item);
      const actorType = this.item.actor?.type ?? "character";
      // On a character's own copy, a row with a field offers a quick effect:
      // Start until one exists, then its state, and Refresh once it is stale.
      const canQuick = Boolean(this.item.actor) && this.isEditable;
      // The rows are the import's reading of the page; a seat that can edit
      // the item corrects or adds one in the effect-row editor, which writes
      // the item directly.
      context.effectsEditable = this.isEditable;
      const ownRolls = rollsOf(this.item);
      context.effectRows = (extras.effects ?? []).map((e, index) => {
        const row = describeEffect(e, V, this);
        const scope = rollScopeChip(e, ownRolls);
        if (scope) row.appliesToRoll = scope;
        const disposition = e?.type === "modifier" ? modifierDisposition(e, { actorType }) : null;
        const keys = disposition ? DISPOSITION_KEYS[disposition.kind] : null;
        if (keys) {
          row.disposition = { label: game.i18n.localize(keys[0]), tip: game.i18n.localize(keys[1]) };
          row.unverified = unverified;
        }
        const quick = canQuick && disposition ? quickEffectStatus(this.item, index) : null;
        if (quick) {
          const state = QUICK_STATE_KEYS[quick.state];
          row.quick = {
            index,
            start: quick.state === "none",
            refresh: quick.state === "stale",
            startsOff: quick.plan.startsOff,
            ...(state ? { label: game.i18n.localize(state[0]), tip: game.i18n.localize(state[1]) } : {}),
          };
        }
        // Carry the whole ladder so the row can show every level, not a summary
        // that looks like the value only changes at a few of them.
        const bp = e.value?.breakpoints;
        if (isDenseLadder(bp)) {
          row.ladder = { levels: bp.map((b) => b.atLevel), values: bp.map((b) => `${b.value}+`) };
        }
        return row;
      });
      const d = extras.defenses ?? {};
      context.defenseRows = ["immunities", "resistances", "susceptibilities"]
        .map((k) => ({
          key: k,
          label: k.charAt(0).toUpperCase() + k.slice(1),
          damage: Array.from(d[k]?.damage ?? []),
          effects: Array.from(d[k]?.effects ?? []),
          conditions: Array.from(d[k]?.conditions ?? []),
        }))
        .filter((r) => r.damage.length || r.effects.length || r.conditions.length);
      // One row per roll the ability offers. A target that varies shows its
      // whole ladder, because the number alone would be a lie at other ranks.
      // Read through rollsOf() — the single read path — so an ability whose
      // roll still lives in core's singleton fields presents identically.
      const scales = scalesFor(this.item.actor, this.item);
      // A throw's rungs, wherever they live: typed onto the throw, or borrowed
      // from a class document's published ladder. The tab shows the whole table
      // either way.
      const borrows = (t) => (t?.kind === "progression" || (!t?.kind && t?.as)) && Boolean(t?.table);
      const ladderRowsFor = (r) => {
        if (measures(r)) return [];
        const t = r.target ?? {};
        if (borrows(t)) {
          try {
            return ladderRungs(t.as, t.table);
          } catch {
            return [];
          }
        }
        return t.breakpoints ?? [];
      };
      /**
       * A borrowed ladder's name, fraction, and rounding, for a header keyed to
       * the LENDING class's levels rather than the reader's own.
       */
      const borrowedAs = (r) => {
        const t = r.target ?? {};
        if (!borrows(t)) return null;
        let name = t.as;
        try {
          name = className(t.as, this);
        } catch {
          /* an unpublished class still labels the row with its key */
        }
        const fraction = levelFactorLabel(t);
        return { name, fraction, round: t.round ? V.VALUE_ROUNDING?.[t.round]?.label : "" };
      };
      context.rollRows = rollsOf(this.item).map((r, i) => {
        const key = keyOf(r, i);
        const verdict = throwOutcome(r, this.item.actor, this.item);
        const rungs = ladderRowsFor(r);
        const borrowed = borrowedAs(r);
        const suffix = r.rollType === "below" ? "-" : r.rollType === "result" ? "" : "+";
        // A `conditional` target names its own scale; every other shape is read
        // at the roll's. Label the ladder with whichever one it is actually
        // stepped by, or the header claims a progression it does not have.
        const scaleKey = (r.target?.kind === "conditional" ? r.target.on : r.scale) || "level";
        return {
          key,
          label: labelOf(r),
          // ONE renderer for what a throw reads as — a measure shows its dice,
          // a lettered rung shows its cell, a number shows the number. A "?"
          // here says the throw is misconfigured, and it is reserved for the
          // one case that actually is: a scored throw with nothing to score by.
          display: throwText(r, this.item.actor, this.item) || (rungs.length > 1 ? "—" : "?"),
          // What the character is due at this rung, when it is not a number.
          // The row already shows the cell; this is what makes it a sentence.
          note:
            verdict.outcome === "auto"
              ? autoText(verdict)
              : verdict.outcome === "none"
                ? game.i18n.format("ACKS-ABILITIES.roll.noneDetail", { cell: verdict.text || "—" })
                : "",
          condition: r.condition,
          // Which level of WHOSE the ladder is read at, said out loud whenever
          // it is not simply this character's own.
          readAt: borrowed?.fraction
            ? game.i18n.format("ACKS-ABILITIES.roll.readAt", {
                cls: borrowed.name,
                fraction: borrowed.fraction,
                at: effectiveLevel(r.target, scales.level, r.target?.round || "up"),
              })
            : "",
          ladder:
            rungs.length > 1
              ? {
                  // A borrowed table is headed by the LENDING class's levels.
                  scaleLabel: borrowed
                    ? game.i18n.format("ACKS-ABILITIES.roll.borrowedScale", { cls: borrowed.name })
                    : (V.VALUE_SCALES?.[scaleKey]?.label ?? scaleKey),
                  steps: rungs.map((b) => b.atLevel),
                  // A rung prints its own CELL where it has one, for a table
                  // whose rungs are not all numbers. Suffixing those with "+"
                  // would read them as targets.
                  values: rungs.map((b) => (b.text ? b.text : b.value == null ? "—" : `${b.value}${suffix}`)),
                }
              : null,
        };
      });
      context.scales = scales;
      // Converted content still imports; it just carries a notice. Removed-on-
      // purpose reads as a caution, merely-omitted as info, and a RENAME names
      // what the reader's book calls it. Wording and icon come from lib's
      // vocabulary.
      const statusKey = extras.conversionStatus || (extras.deprecated ? "deleted" : "");
      const status = statusKey ? V.CONVERSION_STATUS?.[statusKey] : null;
      context.notice = status
        ? {
            severity: status.severity,
            cls: status.severity === "caution" ? "acks-callout--warning" : "",
            icon: status.icon,
            label: status.label,
            tip: V.conversionTip?.(statusKey, extras.conversionFrom || this.item.name),
            replacedBy: extras.replacedBy ? refName(extras.replacedBy, this) : "",
          }
        : null;
      // An alias is a real ability whose text lives under another entry. Say so
      // — otherwise the two look like accidental duplicates.
      context.aliasOf = extras.aliasOf ? refName(extras.aliasOf, this) : null;
      // Capabilities read better as the thing they stand for than as raw
      // tokens: "kw:sensingevil" is the Sensing Evil capability.
      Object.assign(context, providedContext(extras.provides, this));
      return context;
    }

    /**
     * Swaps the details partial the description tab renders (the roll block
     * moves to the Rolls tab) and tells it whether the ability throws at all.
     * `system.blindroll` stays on this tab — the default for every throw
     * that states no `secrecy` of its own — gated on `hasRolls`.
     * @override
     */
    async _prepareDescriptionContext(context) {
      const prepared = await super._prepareDescriptionContext(context);
      prepared.getDetailsPartialPath = () => `${T}/details-ability.hbs`;
      prepared.hasRolls = rollsOf(this.item).length > 0;
      return prepared;
    }

    /**
     * Foundry's Active Effects render INSIDE the mechanics tab, so the system's
     * effects context has to be prepared for a part the system does not know
     * carries them. Everything else defers to the system.
     * @override
     */
    async _preparePartContext(partId, context, options) {
      context = await super._preparePartContext(partId, context, options);
      if (partId === "rolls") {
        context.strike = strikeView(this.item);
      }
      if (partId === "mechanics") {
        context.tab = context.tabs[partId];
        context.coreEffectsPartial = CORE_EFFECTS_PARTIAL;
        // A language carrier shows its slots here. The filled ones are read
        // back as DOCUMENTS, so a language deleted off the character sheet is
        // simply gone from the list and its slot is free again. `empty` is a
        // list rather than a count so the template can render one placeholder
        // per free slot without arithmetic in Handlebars.
        const slots = slotsOf(this.item);
        if (slots) {
          const filled = filledLanguages(this.item);
          const free = Math.max(0, slots.capacity - filled.length);
          context.languageSlots = {
            capacity: slots.capacity,
            entries: filled.map((i) => ({ name: i.name, uuid: i.uuid })),
            free,
            empty: Array.from({ length: free }, (_, i) => i),
          };
        } else {
          context.languageSlots = null;
        }
        // Reuse the system's own preparation — the Active Effects list is its
        // data, rendered through its partial, just on a different tab.
        if (typeof this._prepareEffectsContext === "function") {
          context = await this._prepareEffectsContext(context);
        }
      }
      return context;
    }

    /**
     * A language dropped on the carrier fills a slot rather than being stored
     * on the item — the model records the tongue, never consumes the document.
     * @override
     */
    async _onDropItem(event, item) {
      if (slotsOf(this.item) && (await onDropLanguage.call(this, item))) return null;
      return super._onDropItem?.(event, item) ?? null;
    }

    /**
     * Merge submitted extras over the stored flag (unrendered fields survive)
     * and run them through the schema so blanks stay null, never 0.
     * @override
     */
    _prepareSubmitData(event, form, formData, updateData) {
      const submitData = super._prepareSubmitData(event, form, formData, updateData);
      settleLanguageGrant(submitData, this.item.getFlag?.(MODULE_ID, LANGUAGE_GRANT_FLAG));
      foldStrikeForm(submitData, this.item);
      const path = `flags.${MODULE_ID}.${FLAG_EXTRAS}`;
      const raw = foundry.utils.getProperty(submitData, path);
      if (raw && typeof raw === "object") {
        const stored = foundry.utils.deepClone(this.item.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {});
        // The Rolls tab may show a roll still living in core's singleton
        // fields (rollsOf() folds it for display); seed the merge base with
        // that so editing it materializes here instead of losing fields the
        // form did not render.
        if (!(stored.rolls ?? []).length) {
          const folded = rollsOf(this.item);
          if (folded.length) stored.rolls = foundry.utils.deepClone(folded);
        }
        // The entry whose text this one shares is typed by its name and stored as its id; a name the library lacks leaves what was stored.
        settleAlias(raw, stored);
        // Ticked selection boxes carry no name (so they cannot collide with the
        // array path); folded into the free-text line here, boxes first in
        // vocabulary order, then the fallback line. A typed phrase the
        // vocabulary recognises is stored as its key at once.
        const root = elementOf(form) ?? this.element;
        const boxes = [...(root?.querySelectorAll("[data-selection-pick]") ?? [])];
        if (boxes.length) {
          const V = globalThis.acksExtras?.lib?.vocab;
          const vocab = V?.selectionVocabFor?.(this.item, raw.category ?? stored.category);
          const picked = boxes.filter((b) => b.checked).map((b) => b.dataset.selectionPick);
          const free = String(raw.selections ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((f) => (vocab && V?.matchSelectionKey?.(vocab, f)) || f);
          raw.selections = [...picked, ...free.filter((f, i) => !picked.includes(f) && free.indexOf(f) === i)];
        }
        const merged = foundry.utils.mergeObject(stored, raw, { inplace: false, overwrite: true, insertKeys: true });
        // selections is authoritative from the form (an emptied list must stick).
        if (Array.isArray(raw.selections)) merged.selections = raw.selections;
        // The "(spec)" suffix is derived from the picks, never typed, and only
        // when the ability has a vocabulary; clearing stored picks removes it.
        if (Array.isArray(merged.selections)) {
          const V = globalThis.acksExtras?.lib?.vocab;
          const vocab = V?.selectionVocabFor?.(this.item, merged.category);
          const named = vocab
            ? nameForSelections(submitData.name ?? this.item.name, storedSelections(this.item), merged.selections, vocab)
            : null;
          if (named) submitData.name = named;
        }
        try {
          foundry.utils.setProperty(submitData, path, AbilityExtras.normalize(merged));
        } catch (error) {
          console.error(`${MODULE_ID} | extras normalization failed; saving merged data as-is`, error);
          foundry.utils.setProperty(submitData, path, merged);
        }
      }
      return submitData;
    }
  };
}
