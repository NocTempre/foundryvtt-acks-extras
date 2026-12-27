/* global game, foundry, document, ChatMessage, CONFIG */
/**
 * The Construction panel — what the item IS and where it sits, stated as the
 * declarations that outrank inference: its base type; a weapon's type, class,
 * size, grips and qualities; masterwork, condition, silver plating, material, a
 * shield's variant and a helmet's weight; the places it may sit; what a
 * harness secures; what reaching into a container costs.
 *
 * Built by hand rather than templated because every row is a live control
 * over a feature's own writer, and the writes happen INSIDE the sheet's
 * submit-on-change form: each control stops its own change event, or core's
 * form handler re-renders the sheet from its stale form data on top of the
 * write. `construction-model.mjs` makes the decisions on plain data; this file
 * reads the item and binds them.
 *
 * One rule for the controls: a registered enum picked ONE of is a dropdown, a
 * set picked SEVERAL of is a strip of chips showing every option with the
 * applying ones coloured — solid for a declaration, dashed for an inference —
 * and free text is the fallback for what no registered value names. Nothing
 * here writes until the sheet is armed (`editing`).
 */
import { MODULE_ID, ITEM_FLAGS, LANG } from "../constants.mjs";
import { makeLoc, el, escape } from "../../lib/util.mjs";
import { postInChatMode } from "../../lib/roll-audience.mjs";
import { SIZE, MASTERWORK, SILVER } from "../config.mjs";
import { shieldVariantKeys, shieldVariantsSource } from "../overlays/shield-variants.mjs";
import { gearRulesKnown, shieldFormsTableFigure } from "../gear-rules-figure.mjs";
import {
  setMasterwork, masterworkTiersFor, scavengeItem, clearScavenged, setScavengedRow, scavengedOptions,
  setShieldVariant, setGearSlotList, setGearAccess, setGearRelief, setCarryingDevice, setGearLoaded, SLOT_AUTO,
  setWeaponProfile, setWeaponSize, setWeaponGrips, setWeaponCategory, declaredWeaponClass, setWeaponHeading, weaponHeadingField, setArmorPiece, armorPieceOf, ARMOR_PIECES,
} from "../actions.mjs";
import { masterworkTierOf, heldMasterwork, scavengedOf, layerSummary, layerProvenance } from "../properties.mjs";
import { canBeSilvered, isSilvered, setSilvered, platingOf } from "../silver.mjs";
import { heldVariations, libraryVariation } from "../printed-layers.mjs";
import { coreDamageKey, damageTypeLabel, damageTypeUpdate, extraordinaryOf, ownDamageType, silverOf } from "../../lib/damage-type.mjs";
import { classifyWeapon, isHelmet, inferGear, weaponIdentity, inferredGrips, statedSizeOf } from "../profiles.mjs";
import { weaponName, CATEGORY_TOKENS } from "../training-view.mjs";
import { weaponKeys, weaponRow, hasWeaponRows } from "../../lib/weapons.mjs";
import { figureState, figureTip } from "../weapon-figures.mjs";
import { setBaseType } from "../variation-items.mjs";
import { baseTypesFor, declaredBaseType, baseTypeOf } from "../base-types.mjs";
import { inferBaseType } from "../base-type-infer.mjs";
import { declaresSlots, slotsOf, gearOf, reliefOf } from "../../lib/item-model.mjs";
import { ACCESS_COSTS, retrievalAccessSource, slotCapacity, slotCapacitySource, ITEM_TYPE, DAMAGE_TYPES } from "../../lib/vocab.mjs";
import { LABELABLE } from "../../lib/a11y.mjs";
import { CONSTRUCTION_PAGES } from "./view-model.mjs";
import { helmetType } from "../overlays/enclosing-helm.mjs";
import { materialVocabulary, itemLossMaterials, isVulnerable, setMaterial, materialOf } from "../overlays/item-loss.mjs";
import { tableFor, scavengedSource } from "../overlays/scavenged.mjs";
import { isContainer } from "../containers.mjs";
import { wearLabel } from "../wear.mjs";
import {
  CHIP, placeChips, nextPlaces, gripChips, nextGrips, qualityChips, nextQuality, otherTags, withTag, withoutTag,
} from "./construction-model.mjs";

const loc = makeLoc(LANG);
/** The option every display of a held variation passes: a concealed one is left out for a seat that may not see it. */
const SEEN = Object.freeze({ seenOnly: true });

/** The class a chip wears in each state. */
const CHIP_CLASS = Object.freeze({ [CHIP.ON]: "acks-tag--solid", [CHIP.AUTO]: "is-auto", [CHIP.OFF]: "acks-tag--ghost" });

/**
 * The qualities a weapon's strip offers: its two uses, then every special
 * property the system's weapon schema declares, each with the label the
 * system's own sheet gives it.
 */
function qualityRegistry(item) {
  const uses = [
    { key: "melee", label: game.i18n.localize("ACKS.items.Melee") },
    { key: "missile", label: game.i18n.localize("ACKS.items.Missile") },
  ];
  const special = Object.keys(item.system?.special ?? {}).map((key) => ({ key, label: game.i18n.localize(`ACKS.weapon.label.${key}`) }));
  return [...uses, ...special];
}

/** Chat card summarising a scavenged roll (d20s + the mechanical condition). */
async function postScavengeCard(item, { rolls, cond }) {
  const mech = [];
  if (cond.attack) mech.push(`${cond.attack} attack`);
  if (cond.damage) mech.push(`${cond.damage} damage`);
  if (cond.ac) mech.push(`${cond.ac} AC`);
  if (cond.encumbrance) mech.push(`+${cond.encumbrance} stone`);
  if (cond.initiative) mech.push(`${cond.initiative} initiative`);
  if (cond.breaks) mech.push(game.i18n.localize("ACKS-EQUIPMENT.itemSheet.condition.breakable"));
  if (cond.cannotSneak) mech.push("cannot sneak/hide");
  const labels = cond.labels.length ? cond.labels.join("; ") : "Serviceable";
  const content
    = `<div class="acks-equipment-scavenge-card"><strong>${item.name}</strong> — `
      + `${game.i18n.localize("ACKS-EQUIPMENT.action.scavenge")} (d20: ${rolls.join(", ")})<br>${labels}${
        mech.length ? `<br><em>${mech.join(", ")}</em>` : ""
      }<br>${Math.round(cond.valueMultiplier * 100)}% of normal value</div>`;
  await postInChatMode({ content, speaker: ChatMessage.getSpeaker({ actor: item.parent }) });
}

/**
 * What `buildConstructionPanel` hands a group of rows built apart from it.
 * @typedef {object} PanelTools
 * @property {(labelKey: string, control: HTMLElement) => HTMLElement} row
 * @property {(options: {value: string, label: string}[], current: string, onPick: (value: string) => unknown) => HTMLSelectElement} select
 * @property {(spec: {label: string, state: string, tooltip?: string, handler: () => unknown}) => HTMLElement} chip
 * @property {(node: HTMLElement, handler: () => unknown) => void} onChange
 * @property {boolean} editing
 */

/**
 * A weapon's damage type, and whether its damage is extraordinary.
 * @param {Item} item
 * @param {Pick<PanelTools, "row" | "select" | "chip">} tools
 */
function damageRows(item, { row, select, chip }) {
  const types = Object.keys(DAMAGE_TYPES).filter((value) => coreDamageKey(value)).map((value) => ({ value, label: damageTypeLabel(value) }));
  const extraordinary = extraordinaryOf(item);
  const both = el("div", "acks-extras-item-sheet__prop-group");
  both.append(
    select([{ value: "", label: loc("props.damageTypeNone") }, ...types], ownDamageType(item) ?? "", (value) => item.update(damageTypeUpdate(value))),
    chip({
      label: loc("props.extraordinary"), state: extraordinary ? CHIP.ON : CHIP.OFF, tooltip: loc("props.extraordinaryHint"),
      handler: () => item.update({ "system.damage.base.extraordinary": !extraordinary }),
    }),
  );
  row("ACKS-EQUIPMENT.props.damageType", both);
}

/**
 * Which carrying device a piece of gear is, and what a loaded bowquiver counts as.
 * @param {Item} item
 * @param {boolean} carries the gear is worn or holds things, so the choice is offered
 * @param {Pick<PanelTools, "row" | "select" | "onChange" | "editing">} tools
 */
function deviceRows(item, carries, { row, select, onChange, editing }) {
  /** @type {string[]} */
  const kinds = [ITEM_FLAGS.HARNESS, ITEM_FLAGS.BOWQUIVER];
  const device = kinds.find((kind) => item.getFlag(MODULE_ID, kind)) ?? "";
  if (item.type !== ITEM_TYPE.item || (!device && !carries)) return;
  const options = ["", ...kinds].map((value) => ({ value, label: loc(`props.deviceKind.${value || "none"}`) }));
  row("ACKS-EQUIPMENT.props.device", select(options, device, (value) => setCarryingDevice(item, value)));
  if (device !== ITEM_FLAGS.BOWQUIVER) return;
  const box = document.createElement("input");
  box.className = "acks-input acks-input--line acks-nums acks-extras-item-sheet__prop-input";
  const { loaded6 } = /** @type {{loaded6?: number | null}} */ (gearOf(item));
  Object.assign(box, { type: "number", min: "0", step: "1", placeholder: loc("props.reliefNone"), disabled: !editing, value: String(loaded6 ?? "") });
  onChange(box, () => setGearLoaded(item, box.value));
  row("ACKS-EQUIPMENT.props.loaded", box);
}

/**
 * Build the panel, a section for each of its pages. `editing` is the sheet's armed state: every control is
 * rendered either way, so the reading stays on screen, and is disabled until
 * the sheet is armed. `redraw` is the sheet, re-rendered when the library's
 * variations load, which is what says whether a masterwork tier or the silver
 * plating can be put on.
 * @param {Item} item
 * @param {{editing?: boolean, redraw?: object | null}} [options]
 * @returns {Record<string, HTMLElement>} by `CONSTRUCTION_PAGES`
 */
export function buildConstructionPanel(item, { editing = false, redraw = null } = {}) {
  const pages = Object.fromEntries(CONSTRUCTION_PAGES.map((key) => [key, el("section", "acks-extras-item-sheet__props")]));
  /** The page the next row goes on. */
  let section = pages.kind;
  /** @param {() => unknown} fn */
  const guard = (fn) => Promise.resolve(fn()).catch((error) => console.error(`${MODULE_ID} | item property`, error));

  const row = (labelKey, control) => {
    const g = el("div", "acks-extras-item-sheet__prop");
    // The caption is a `<label>` only where the row holds something a label can
    // name. Half these rows carry a note or a strip of buttons instead, and a
    // `<label>` over one of those names nothing — a defect, not a style. The
    // class is what carries the look, so both tags render the same.
    const names = control.matches?.(LABELABLE) || Boolean(control.querySelector?.(LABELABLE));
    g.append(el(names ? "label" : "span", "acks-extras-item-sheet__prop-label", labelKey ? game.i18n.localize(labelKey) : ""), control);
    section.append(g);
    return g;
  };
  /** @param {string} text */
  const note = (text) => row("", el("span", "acks-extras-item-sheet__prop-note", text)).classList.add("is-note");

  // OUR CONTROLS LIVE INSIDE THE SHEET'S <form>, and it submits on change: an
  // un-stopped change event bubbles to the form handler, which re-renders the
  // sheet from ITS form data — throwing away the write we were in the middle
  // of making. So every control's change is stopped here before it reaches
  // the form.
  /**
   * @param {HTMLElement} node
   * @param {() => unknown} handler
   */
  const onChange = (node, handler) => {
    node.addEventListener("change", (ev) => {
      ev.stopPropagation();
      void guard(handler);
    });
  };
  /**
   * @param {HTMLElement} node
   * @param {() => unknown} handler
   */
  const onClick = (node, handler) => {
    node.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void guard(handler);
    });
  };

  /**
   * A dropdown — the control for "which ONE of these is it?". An option may be `disabled`.
   * @type {(options: {value: string, label: string, disabled?: boolean}[], current: string, onPick: (value: string) => unknown) => HTMLSelectElement}
   */
  const select = (options, current, onPick) => {
    const s = el("select", "acks-input acks-input--line acks-extras-item-sheet__prop-input");
    s.innerHTML = options.map((o) => `<option value="${escape(o.value)}"${o.disabled ? " disabled" : ""}>${escape(o.label)}</option>`).join("");
    s.value = current;
    s.disabled = !editing;
    onChange(s, () => onPick(s.value));
    return s;
  };

  /** A small inline action button — rolling, applying, removing. */
  const button = (text, tooltipKey, handler, extraClass = "") => {
    const b = el("button", `acks-btn acks-btn--quiet acks-btn--sm ${extraClass}`.trim(), text);
    b.type = "button";
    b.disabled = !editing;
    if (tooltipKey) b.dataset.tooltip = game.i18n.localize(tooltipKey);
    onClick(b, handler);
    return b;
  };

  /** One chip of a strip: a pressed button in one of the three states. */
  const chip = ({ label, state, locked = false, tooltip, handler }) => {
    const b = el("button", `acks-tag acks-extras-item-sheet__chip-toggle ${CHIP_CLASS[state]}${locked ? " is-locked" : ""}`, label);
    b.type = "button";
    b.setAttribute("aria-pressed", state === CHIP.OFF ? "false" : "true");
    if (tooltip) b.dataset.tooltip = tooltip;
    b.disabled = !editing || locked;
    onClick(b, handler);
    return b;
  };

  /** A strip: the Auto chip, then every option — the control for "which of these apply?". */
  const strip = ({ chips, declared, labelOf, tooltipOf, onAuto, onToggle }) => {
    const group = el("div", "acks-tag-group acks-extras-item-sheet__prop-strip");
    group.append(chip({ label: loc("props.auto"), state: declared ? CHIP.OFF : CHIP.AUTO, tooltip: loc("props.autoHint"), handler: onAuto }));
    for (const c of chips) {
      group.append(chip({ label: labelOf(c.key), state: c.state, locked: c.locked, tooltip: tooltipOf(c), handler: () => onToggle(c.key) }));
    }
    return group;
  };

  // BASE TYPE — what the item is, as the books sort equipment. "Auto" is the
  // name guess; the choices are the base types core lets this document type
  // carry.
  const baseGuess = baseTypeOf({ type: item.type, name: item.name, system: item.system, flags: {} }, { infer: inferBaseType });
  row("ACKS-EQUIPMENT.props.baseType", select(
    [{ value: "", label: loc("props.baseTypeAuto", { guess: game.i18n.localize(`ACKS-EQUIPMENT.baseType.${baseGuess}`) }) },
      ...baseTypesFor(item.type).map((k) => ({ value: k, label: game.i18n.localize(`ACKS-EQUIPMENT.baseType.${k}`) }))],
    declaredBaseType(item) ?? "",
    (v) => setBaseType(item, v || null),
  ));

  // PIECE — a helmet and a horse's barding are armour documents that no magic suit is dealt on.
  if (item.type === ITEM_TYPE.armor) {
    row("ACKS-EQUIPMENT.props.armorPiece", select(
      [{ value: SLOT_AUTO, label: loc("props.armorPieceKind.suit") }, ...ARMOR_PIECES.map((k) => ({ value: k, label: loc(`props.armorPieceKind.${k}`) }))],
      armorPieceOf(item) ?? SLOT_AUTO,
      (v) => setArmorPiece(item, v),
    ));
  }

  // WHAT THE WEAPON IS — the declarations that outrank the name inference
  // (see docs/equipment/DECISIONS.md, "What a weapon IS is declared, not
  // read off its name (2026-09-07)").
  if (item.type === ITEM_TYPE.weapon) {
    const identity = weaponIdentity(item);
    const profile = classifyWeapon(item);
    const auto = weaponIdentity(item, { ignoreDeclared: true });
    const classLabel = (cat) => (cat ? game.i18n.localize(`ACKS-LIB.weaponCat.${cat}`) : "");
    // The "Auto" option of a control whose table answer is blank carries no guess.
    const autoLabel = (key, guess) => (guess ? loc(key, { guess }) : loc("props.auto"));
    // What the weapon table's row says, beside what the item declares: the
    // "Auto" answer of the class and size controls, and each figure's tooltip.
    const figures = weaponRow(identity.key) ?? {};
    /**
     * A row with the provenance of the figure it shows as its tooltip. The
     * tooltip rides the row, not the control: a control disabled until the sheet
     * is armed raises no pointer events of its own.
     */
    const withTip = (rowEl, field, declared, labelKey) => {
      rowEl.dataset.tooltipText = figureTip(figureState({ key: identity.key, field, declared }), game.i18n.localize(labelKey));
      return rowEl;
    };

    withTip(row("ACKS-EQUIPMENT.props.weaponType", select(
      [{ value: SLOT_AUTO, label: auto.key ? loc("props.weaponTypeAuto", { guess: weaponName(auto.key) }) : loc("props.weaponTypeAutoNone") },
        ...weaponKeys().map((k) => ({ value: k, label: weaponName(k) })).sort((a, b) => a.label.localeCompare(b.label))],
      identity.source === "flag" ? identity.key : SLOT_AUTO,
      (v) => setWeaponProfile(item, v),
    )), null, identity.source === "flag" ? identity.key : null, "ACKS-EQUIPMENT.props.weaponType");
    // An unidentified weapon has no class and no size beyond what the item
    // declares; naming the consequence here connects this control to the badge
    // that sent the reader.
    // With no weapon table the note is left out: nothing can name the weapon.
    if (identity.key && identity.source) {
      note(loc("props.weaponTypeNote", {
        weapon: weaponName(identity.key),
        category: classLabel(profile.cat),
        source: game.i18n.localize(`ACKS-EQUIPMENT.props.weaponTypeSource.${identity.source}`),
      }));
    } else if (hasWeaponRows()) {
      note(loc("props.weaponTypeNone"));
    }

    // CLASS — the six the character sheet's training lists, in its order
    // and its words. The table row's class is the "Auto" answer; declaring
    // one is what makes a weapon no row identifies count as trained.
    const classDeclared = declaredWeaponClass(item);
    withTip(row("ACKS-EQUIPMENT.props.weaponClass", select(
      [{ value: SLOT_AUTO, label: autoLabel("props.weaponClassAuto", classLabel(figures.cat)) },
        ...CATEGORY_TOKENS.map((c) => ({ value: c.cat, label: game.i18n.localize(c.label) }))],
      classDeclared ?? SLOT_AUTO,
      (v) => setWeaponCategory(item, v),
    )), "cat", classDeclared, "ACKS-EQUIPMENT.props.weaponClass");

    // HEADING — where the weapon table lists it, the second way a weapon is placed among the kinds a class names.
    const heading = weaponHeadingField(item, editing);
    onChange(heading, () => setWeaponHeading(item, heading.value));
    row("ACKS-EQUIPMENT.props.weaponHeading", heading).dataset.tooltipText = loc("props.weaponHeadingHint");

    damageRows(item, { row, select, chip });

    section = pages.handling;
    const sizeDeclared = statedSizeOf(item);
    withTip(row("ACKS-EQUIPMENT.props.weaponSize", select(
      [{ value: SLOT_AUTO, label: autoLabel("props.weaponSizeAuto", figures.size ? game.i18n.localize(`ACKS-EQUIPMENT.size.${figures.size}`) : "") },
        ...Object.values(SIZE).map((s) => ({ value: s, label: game.i18n.localize(`ACKS-EQUIPMENT.size.${s}`) }))],
      String(sizeDeclared ?? SLOT_AUTO),
      (v) => setWeaponSize(item, v),
    )), "size", sizeDeclared, "ACKS-EQUIPMENT.props.weaponSize");

    // GRIPS — the hands the weapon may be held in, as two chips because that
    // is what the answer is: one of them, or both (versatile). The size table's
    // answer shows dashed until one is declared; both off returns to it.
    const grips = { declared: profile.grips, inferred: inferredGrips(profile) };
    const gripsRow = row("ACKS-EQUIPMENT.props.grips", strip({
      chips: gripChips(grips),
      declared: Boolean(grips.declared),
      labelOf: (k) => game.i18n.localize(`ACKS-EQUIPMENT.grip.${k}`),
      tooltipOf: () => loc("props.gripsHint"),
      onAuto: () => setWeaponGrips(item, SLOT_AUTO),
      onToggle: (k) => setWeaponGrips(item, nextGrips(grips, k) ?? SLOT_AUTO),
    }));
    // Auto reads the size: with none imported the hands are unknown and count
    // as one, and the note names the grips without citing a size nothing states.
    const gripsFromSize = !grips.declared && profile.melee && profile.size == null && !profile.twoHandedForced;
    withTip(gripsRow, "size", grips.declared, "ACKS-EQUIPMENT.props.grips");
    note(loc(grips.declared ? "props.gripsNote" : gripsFromSize ? "props.gripsAutoNoSize" : "props.gripsAuto", { grips: game.i18n.localize(`ACKS-EQUIPMENT.grip.${grips.declared ?? grips.inferred}`) }));

    // QUALITIES — the weapon's two uses and the system's special properties,
    // every one offered; a chip writes the field the attack reads.
    const registry = qualityRegistry(item);
    const stored = item.system.customTags ?? [];
    const qualities = el("div", "acks-tag-group acks-extras-item-sheet__prop-strip");
    // A plating sets the Silver quality for as long as it is held, so its chip is not offered.
    const plating = platingOf(item);
    const platingSeen = platingOf(item, SEEN);
    for (const q of qualityChips(registry, item.system)) {
      const set = q.key === SILVER.quality && Boolean(plating);
      qualities.append(chip({
        label: q.label,
        state: q.on ? CHIP.ON : CHIP.OFF,
        locked: set,
        tooltip: set && platingSeen ? loc("props.platedChip", { name: platingSeen.name }) : loc("props.qualitiesHint"),
        handler: () => item.update({ system: nextQuality(registry, q.key, !q.on) }),
      }));
    }
    row("ACKS-EQUIPMENT.props.qualities", qualities);

    // OTHER TAGS — the system's custom tags: free text, for what no quality
    // above names.
    const others = el("div", "acks-tag-group acks-extras-item-sheet__prop-strip");
    for (const text of otherTags(stored)) {
      const tag = el("span", "acks-tag", text);
      if (editing) {
        const x = el("button", "acks-extras-ctl");
        x.type = "button";
        x.innerHTML = '<i class="fa-solid fa-xmark" inert></i>';
        x.dataset.tooltip = loc("props.removeTag");
        onClick(x, () => item.update({ "system.customTags": withoutTag(stored, text) }));
        tag.append(x);
      }
      others.append(tag);
    }
    const add = el("input", "acks-input acks-input--line acks-extras-item-sheet__prop-input is-tag");
    add.type = "text";
    add.placeholder = loc("props.otherTagsAdd");
    add.dataset.tooltip = loc("props.otherTagsHint");
    add.disabled = !editing;
    onChange(add, () => {
      const next = withTag(stored, add.value);
      if (next) return item.update({ "system.customTags": next });
      add.value = "";
    });
    others.append(add);
    row("ACKS-EQUIPMENT.props.otherTags", others);
  }

  section = pages.quality;
  if (item.type === ITEM_TYPE.weapon || item.type === ITEM_TYPE.armor) {
    // MASTERWORK — a bucket of the RR p159 tiers. A pick puts the library's
    // variation for the tier on the item, so a tier whose variation is not
    // imported is greyed, with the page its figure prints on in its label. A
    // masterwork variation no tier names (made by hand) is shown by its name.
    const library = heldVariations(redraw);
    const heldMw = heldMasterwork(item, SEEN);
    const tier = masterworkTierOf(item, SEEN);
    const tierLabel = (t) => game.i18n.localize(`ACKS-EQUIPMENT.masterwork.${t}`);
    const current = tier ?? heldMw?.system?.key ?? "none";
    row("ACKS-EQUIPMENT.props.masterwork", select(
      [{ value: "none", label: game.i18n.localize("ACKS-EQUIPMENT.masterwork.none") },
        ...masterworkTiersFor(item.type).map((t) => {
          const imported = t === tier || Boolean(libraryVariation(MASTERWORK[t], library));
          return {
            value: t,
            disabled: !imported,
            label: imported ? tierLabel(t) : loc("props.tierNotImported", { tier: tierLabel(t), cite: game.i18n.localize("ACKS-EQUIPMENT.printed.masterworkPage") }),
          };
        }),
        ...(heldMw && !tier ? [{ value: heldMw.system.key, label: heldMw.name }] : [])],
      current,
      (v) => (v === current ? null : setMasterwork(item, v)),
    ));

    // CONDITION — pick a row of the applicable scavenged table directly, or
    // roll it. Both read the reader's OWN imported table (RR p160, extracted
    // by the importer); with none imported there are no rows and no roll, and
    // the control is blank with the page as its tooltip. "Pristine" clears either way.
    const profile = item.type === ITEM_TYPE.weapon ? classifyWeapon(item) : null;
    const tableKey = tableFor(item, profile);
    const opts = scavengedOptions(tableKey);
    const source = scavengedSource(tableKey);
    const sourceTip = source.state === "missing" ? loc("props.conditionPageCite")
      : source.state === "override" ? loc("props.conditionJudge")
        : source.cite ? loc("props.conditionCite", { cite: source.cite }) : loc("props.conditionImported");
    const sc = scavengedOf(item);
    const cur = sc?.labels?.length === 1 ? String(opts.find((o) => o.label === sc.labels[0])?.value ?? "none") : "none";
    const picker = select(
      [{ value: "none", label: loc("props.pristine") }, ...opts.map((o) => ({ value: String(o.value), label: o.label }))],
      cur,
      (v) => (v === "none" ? clearScavenged(item) : setScavengedRow(item, tableKey, v)),
    );
    // A stacked condition (a reroll produced several) has no single row —
    // say so rather than showing one of them as if it were the whole story.
    picker.dataset.tooltipText = sc?.labels?.length > 1 ? `${sc.labels.join("; ")} · ${sourceTip}` : sourceTip;
    const rollButton = button(game.i18n.localize("ACKS-EQUIPMENT.action.scavengeRoll"), "ACKS-EQUIPMENT.action.scavengeHint",
      async () => {
        const r = await scavengeItem(item);
        if (r) await postScavengeCard(item, r);
      });
    const g = el("div", "acks-extras-item-sheet__prop-group");
    g.append(picker, rollButton);
    if (source.state === "missing") {
      // Nothing to roll on: the button stays visible and disabled, and its
      // tooltip is the page.
      rollButton.disabled = true;
      delete rollButton.dataset.tooltip;
      rollButton.dataset.tooltipText = sourceTip;
    }
    row("ACKS-EQUIPMENT.props.condition", g);

    // Masterwork buys numbers, never eligibility against a magical monster
    // (RR p.159) — said here because the tier picker is exactly where a
    // reader forms the opposite impression.
    if (item.type === ITEM_TYPE.weapon && heldMw && !isSilvered(item, SEEN)) note(loc("props.masterworkReachNote"));

    const summary = layerSummary(item);
    if (summary) {
      const net = el("span", "acks-extras-item-sheet__prop-note", summary);
      const provenance = layerProvenance(item);
      if (provenance) net.dataset.tooltipText = provenance;
      row("ACKS-EQUIPMENT.props.net", net);
    }
  }

  // SILVER (RR ch.4) — a weapon quality, so weapons and ammunition only. A
  // weapon is silver by the system's own field; Plated puts the library's
  // silver variation on the item, which writes that field and applies the price
  // layer (see config.mjs SILVER and `setSilvered`), and is not offered for a
  // weapon already silver or while the variation is not imported.
  if (canBeSilvered(item)) {
    const plated = Boolean(platingOf(item, SEEN));
    const already = item.type === ITEM_TYPE.weapon && !plated && silverOf(item);
    const imported = plated || Boolean(libraryVariation(SILVER.variation, heldVariations(redraw)));
    const yesTip = already ? loc("props.platedAlready") : !imported ? loc("props.platedNotImported", { cite: game.i18n.localize("ACKS-EQUIPMENT.printed.silverPage") }) : "";
    const choice = el("div", "acks-tag-group acks-extras-item-sheet__prop-strip");
    choice.append(
      chip({ label: loc("props.platedYes"), state: plated ? CHIP.ON : CHIP.OFF, locked: !plated && Boolean(yesTip), tooltip: yesTip, handler: () => setSilvered(item, true) }),
      chip({ label: loc("props.platedNo"), state: plated ? CHIP.OFF : CHIP.ON, handler: () => setSilvered(item, false) }),
    );
    row("ACKS-EQUIPMENT.props.plated", choice);
    // The note says which state is in force, so a plating with no figure never
    // reads as one that does nothing.
    note(loc(isSilvered(item, SEEN) ? "props.silverNote" : "props.silverNoneNote"));
  }

  // MATERIAL (any physical item) — "Auto" clears the flag → the name/type guess.
  // The words to pick from are the imported table's; a material already chosen
  // stays selectable whether or not that table is imported.
  const lossTable = itemLossMaterials();
  const chosen = (/** @type {string | undefined} */ (item.getFlag(MODULE_ID, ITEM_FLAGS.MATERIAL)) ?? "auto").toLowerCase();
  const words = [...new Set([...materialVocabulary(lossTable), ...(chosen === "auto" ? [] : [chosen])])].sort();
  row("ACKS-EQUIPMENT.props.material", select(
    [{ value: "auto", label: loc("props.materialAuto", { guess: materialOf(item) }) }, ...words.map((m) => ({ value: m, label: m }))],
    chosen,
    (v) => setMaterial(item, v),
  ));
  // Material has no standing modifier — it decides WHICH damage types can
  // destroy the item (JJ p398 item loss). Saying so stops it reading as a
  // setting that silently does nothing; with the table unread there is no note.
  const mat = materialOf(item);
  const harms = lossTable ? Object.keys(lossTable).filter((dt) => isVulnerable(mat, dt, lossTable)) : null;
  if (lossTable) note(harms.length ? loc("props.materialNote", { types: harms.join(", ") }) : loc("props.materialNoneNote"));

  section = pages.kind;
  if (item.type === ITEM_TYPE.armor && item.system.type === "shield") {
    // The forms are the imported table's rows; a form the item holds that the
    // table lacks stays listed so the control shows what is set. With nothing
    // imported only the plain shield is offered, and one line names the source.
    const held = item.getFlag(MODULE_ID, ITEM_FLAGS.SHIELD_VARIANT) ?? "standard";
    const forms = gearRulesKnown(item) ? shieldVariantKeys(item) : Object.keys(shieldFormsTableFigure() ?? {});
    const formLabel = (k) => (game.i18n.has(`ACKS-EQUIPMENT.variant.form.${k}`) ? loc(`variant.form.${k}`) : k);
    const variantRow = row("ACKS-EQUIPMENT.props.variant", select(
      [{ value: "standard", label: loc("variant.plain") },
        ...[...new Set([...forms, ...(held === "standard" ? [] : [held])])].map((k) => ({ value: k, label: formLabel(k) }))],
      held,
      (v) => setShieldVariant(item, v),
    ));
    // The tooltip rides the row, as the weapon figures' do: the control is
    // disabled until the sheet is armed.
    const origin = shieldVariantsSource(item);
    variantRow.dataset.tooltipText = origin.judge ? loc("variant.judge") : origin.cite;
    if (!forms.length) note(loc("variant.none"));
  }
  if (isHelmet(item)) {
    row("ACKS-EQUIPMENT.props.helm", select(
      [{ value: "light", label: game.i18n.localize("ACKS-EQUIPMENT.helm.light") }, { value: "heavy", label: game.i18n.localize("ACKS-EQUIPMENT.helm.heavy") }],
      helmetType(item),
      (v) => item.setFlag(MODULE_ID, ITEM_FLAGS.HELMET, v),
    ));
  }

  section = pages.places;
  // WHERE IT MAY SIT — every place the character sheet knows, lit where this
  // item may go. The annotate pass infers the set and is sometimes wrong, so
  // the strip is the correction: a click declares the inferred set with that
  // one change, Auto hands it back, and a declared strip with nothing lit is
  // the "carried, worn nowhere" answer — which stops the name heuristics
  // putting a "Great Helm" back on the head. A weapon's hands are its own.
  const inferred = inferGear(item);
  const places = { declared: declaresSlots(item) ? slotsOf(item) : null, inferred: inferred.slots, weapon: item.type === ITEM_TYPE.weapon };
  row("ACKS-EQUIPMENT.props.slot", strip({
    chips: placeChips(places),
    declared: Boolean(places.declared),
    labelOf: wearLabel,
    tooltipOf: (c) => loc(c.locked ? "props.handsLocked" : "props.slotHint"),
    onAuto: () => setGearSlotList(item, null),
    onToggle: (k) => setGearSlotList(item, nextPlaces(places, k)),
  }));
  const effective = places.declared ?? places.inferred;
  const named = effective.map(wearLabel).join(", ");
  note(places.declared
    ? (effective.length ? loc("props.slotDeclared", { slots: named }) : loc("props.slotNone"))
    : (effective.length ? loc("props.slotInferred", { slots: named }) : loc("props.slotAutoNone")));
  // A slot with a capacity is the only mechanic RAW hangs on one (TT: you
  // cannot wear two of the same thing), so say what it is rather than leaving
  // the control looking decorative.
  // A place whose cap is an imported figure says where it came from, and says
  // nothing until it is imported.
  const cap = effective[0] ? slotCapacity(effective[0], item) : null;
  if (Number.isFinite(cap)) {
    const source = slotCapacitySource(effective[0], item);
    const slot = wearLabel(effective[0]);
    if (!source) note(loc("props.slotCapacity", { n: cap, slot }));
    else if (source.state === "override") note(loc("props.slotCapacityRead", { n: cap, slot, source: loc("props.slotCapacityJudge") }));
    else if (source.cite) note(loc("props.slotCapacityRead", { n: cap, slot, source: source.cite }));
  }

  // A CARRYING DEVICE — a harness relieves its wearer of weight, and a loaded
  // bowquiver counts as one stated figure. Offered for gear that is worn or
  // holds things.
  deviceRows(item, effective.length > 0 || isContainer(item), { row, select, onChange, editing });

  // WHAT A HARNESS SECURES — the book's figure, read from the item's own text
  // by the annotate pass or typed here. Unstated secures nothing.
  if (item.getFlag(MODULE_ID, ITEM_FLAGS.HARNESS)) {
    const reliefBox = el("input", "acks-input acks-input--line acks-nums acks-extras-item-sheet__prop-input");
    reliefBox.type = "number";
    reliefBox.min = "0";
    reliefBox.step = "0.5";
    reliefBox.placeholder = loc("props.reliefNone");
    reliefBox.disabled = !editing;
    const relief = reliefOf(item);
    reliefBox.value = relief === null ? "" : String(relief);
    onChange(reliefBox, () => setGearRelief(item, reliefBox.value));
    row("ACKS-EQUIPMENT.props.relief", reliefBox);
  }

  // RETRIEVAL COST — only meaningful once something can be inside it. The
  // capacity that makes it a container is the Details tab's own switch.
  // Provenance of the imported carrier list (RR p. 294).
  if (isContainer(item)) {
    const accessRow = row("ACKS-EQUIPMENT.props.access", select(
      [{ value: SLOT_AUTO, label: loc("props.accessUnset") }, ...Object.keys(ACCESS_COSTS).map((k) => ({ value: k, label: game.i18n.localize(`ACKS-EQUIPMENT.access.${k}`) }))],
      gearOf(item).access || SLOT_AUTO,
      (v) => setGearAccess(item, v),
    ));
    const source = retrievalAccessSource(item);
    accessRow.dataset.tooltipText = source.state === "override" ? loc("props.slotCapacityJudge") : (source.state === "imported" && source.cite) || loc("props.accessCite");
  }

  return pages;
}
