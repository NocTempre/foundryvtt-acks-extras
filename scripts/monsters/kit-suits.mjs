/* global game, Hooks, ui, foundry, fromUuid */
/**
 * What a kit suits, as one group inside the system's bundle item sheet: whether
 * the bundle is offered as a kit, its page reference, and the variants, ranks
 * and troop types it suits (`flags.acks-extras.kit`, `kit-logic.mjs`). It is
 * added the way `item-annotations.mjs` adds the monster group to an item sheet
 * (the generic `renderApplicationV2` hook, the group last in the Details host
 * where the sheet has one), and rebuilt on every render so a write by the
 * importer or a macro shows at once. A list left empty suits anything; a kit
 * that lists nothing in any group says nothing of what it suits.
 *
 * Every control writes at once through `item.update`, and only where the seat
 * may write the item (Foundry's ownership, and a pack not locked); any other
 * seat reads the same group with its controls held. A creature dropped on the Variants box adds the variant its
 * generation stamped (`variantDrop`), and a select beside the box adds one from the family templates' options, for a
 * keyboard; both write the same list. The controls carry
 * `data-field`, not `data-action`, and stop their change from reaching the
 * host sheet's own form submit.
 */
import { MODULE_ID } from "./constants.mjs";
import { elementOf, makeLoc, unset } from "../lib/util.mjs";
import { findItemSheetHost, scrollerOf } from "../lib/item-sheet-host.mjs";
import { bundleRows } from "../lib/bundles-logic.mjs";
import { cookbookId, libraryHeld } from "../lib/library.mjs";
import { TEMPLATE_TYPE } from "../lib/constants.mjs";
import { ROLE_LABELS, ROLE_ORDER, STANDARD_ROLE } from "../importer/leader-roles.mjs";
import { KIT_FLAG, KIT_RANKS, isKitRow, kitOf, suitBoxes, variantDrop } from "./kit-logic.mjs";
import { mountLabel } from "./kit-give.mjs";
import { NO_TROOP, importedOrganisation } from "./organisation.mjs";
import { TROOP_LABELS } from "../importer/kit-presets.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { monsterSets } from "./rules.mjs";

const say = makeLoc("ACKS-MONSTERS");
const CLASS = "acks-monsters-kit";
const TROOP_PREFIX = "ACKS-HENCHMEN.troop";

/** What `kit.row` holds on a kit a Judge marks as worn when given; an imported one names its stored row there. */
const HAND_ROW = "hand";

/** The three lists of `suits` the group edits, in the order it draws them. */
const LISTS = ["variants", "roles", "troops"];

/** What opens the `data-field` of a stat control. */
const STAT_FIELD = "stat.";

/** The figures of `stat` a kit gives its wearer: a blank box leaves the creature's own standing. */
const FIGURES = ["ac", "damage", "move", "morale"];

/** Scroll offsets read before a render, put back once the group is in. */
const pendingScroll = new WeakMap();

/**
 * @typedef {{troop?: string, label?: string, ac?: number | null, damage?: number | null, move?: number | null, morale?: number | null, note?: string}} KitStat
 * @typedef {{variants?: string[], roles?: string[], troops?: string[], notUnits?: string[]}} KitSuits
 * @typedef {{stat?: KitStat | null, suits?: KitSuits, cite?: string, unresolved?: string[], mount?: string, row?: string}} Kit
 */

/**
 * One box of a group: the value it writes, its words, and whether the kit lists it.
 * @type {(options: unknown, stored: string[] | undefined) => {value: string, label: string, checked: boolean}[]}
 */
const boxesOf = suitBoxes;

/**
 * The kit a bundle carries, or null.
 * @type {(item: unknown) => Kit | null}
 */
const kitIn = kitOf;

/** The sheet's item when it is a bundle, else null. */
function bundleOf(app) {
  const item = app?.document;
  return item?.documentName === "Item" && item.type === "bundle" ? item : null;
}

/** Whether this seat may write the item: Foundry's own test, and a pack that is not locked. */
const canWrite = (item) => !item.collection?.locked && Boolean(item.canUserModify?.(game.user, "update") ?? item.isOwner);

/**
 * One element made in the sheet's own document, so a sheet in a window of its own builds it right.
 * @template {keyof HTMLElementTagNameMap} T
 * @param {Document} doc
 * @param {T} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[T]}
 */
function make(doc, tag, className, text = "") {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/**
 * A label that wraps its control, so each window's copy names its own.
 * @param {Document} doc
 * @param {string} caption
 * @param {HTMLElement} control
 * @param {string} [className]
 */
function labelled(doc, caption, control, className = `${CLASS}__field`) {
  const label = make(doc, "label", className);
  label.append(make(doc, "span", `${CLASS}__label`, caption), control);
  return label;
}

/**
 * Build the group for a bundle, with its controls wired to write `item`; `app` is the sheet a late read redraws, `mountName` the creature the kit's mount names.
 * @param {Document} doc
 * @param {Item} item
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {string} mountName
 * @returns {HTMLElement}
 */
function build(doc, item, app, mountName) {
  const kit = kitIn(item);
  const editable = canWrite(item);
  const section = make(doc, "div", CLASS);
  section.setAttribute("role", "group");
  section.setAttribute("aria-label", say("kits.suit.section"));
  section.append(make(doc, "div", `${CLASS}__head`, say("kits.suit.section")));
  section.append(make(doc, "p", `${CLASS}__hint`, say("kits.suit.contents", { n: bundleRows(item).reduce((n, r) => n + r.count, 0) })));

  const offer = make(doc, "label", `${CLASS}__check`);
  const box = make(doc, "input");
  box.type = "checkbox";
  box.checked = Boolean(kit);
  box.disabled = !editable;
  box.dataset.field = "offer";
  offer.append(box, doc.createTextNode(` ${say("kits.suit.offer")}`));
  section.append(offer);
  if (!kit) return wire(section, item);

  const cite = make(doc, "input");
  cite.type = "text";
  cite.value = kit.cite ?? "";
  cite.disabled = !editable;
  cite.dataset.field = "cite";
  cite.setAttribute("data-tooltip-text", say("kits.suit.citeHint"));
  section.append(labelled(doc, say("kits.suit.cite"), cite));
  const waiting = make(doc, "input");
  waiting.type = "text";
  waiting.value = (kit.unresolved ?? []).join(", ");
  waiting.disabled = !editable;
  waiting.dataset.field = "unresolved";
  waiting.setAttribute("data-tooltip-text", say("kits.suit.unresolvedHint"));
  section.append(labelled(doc, say("kits.suit.unresolved"), waiting));
  section.append(...statFields(doc, kit.stat, editable));
  section.append(...givenFields(doc, item, kit, editable, mountName));

  section.append(make(doc, "div", `${CLASS}__sub`, say("kits.suit.suitsHeading")));
  section.append(make(doc, "p", `${CLASS}__hint`, say("kits.suit.suitsHint")));
  for (const key of LISTS) {
    const box = make(doc, "fieldset", `${CLASS}__box`);
    box.append(make(doc, "legend", `${CLASS}__label`, say(`kits.suit.${key}`)));
    const row = make(doc, "div", `${CLASS}__checks`);
    for (const { value, label, checked } of boxesOf(listed(key, app), kit.suits?.[key])) {
      const tick = make(doc, "input");
      tick.type = "checkbox";
      tick.checked = checked;
      tick.value = value;
      tick.disabled = !editable;
      tick.dataset.field = `suits.${key}`;
      const entry = make(doc, "label", `${CLASS}__check`);
      entry.append(tick, doc.createTextNode(` ${label}`));
      row.append(entry);
    }
    box.append(row);
    if (key === "variants") {
      box.append(variantPick(doc, kit.suits?.variants, editable));
      box.append(make(doc, "p", `${CLASS}__hint`, say("kits.suit.dropHint")));
      bindDrop(box, item);
    }
    section.append(box);
  }
  const not = make(doc, "input");
  not.type = "text";
  not.value = (kit.suits?.notUnits ?? []).join(", ");
  not.disabled = !editable;
  not.dataset.field = "notUnits";
  not.setAttribute("data-tooltip-text", say("kits.suit.notUnitsHint"));
  section.append(labelled(doc, say("kits.suit.notUnits"), not));
  return wire(section, item);
}

/** The troop types a kit may be: the ones a family's Kit axis knows, the mercenary types, then the imported organisation's, one row to a label. */
const kitTroops = () => troopRows([...Object.entries(TROOP_LABELS), ...hiredTroops(), ...importedOrganisation().troops.rows.map((r) => [r.key, r.label])]);

/** The mercenary types, as `[key, label]` pairs. */
const hiredTroops = () => Object.entries(foundry.utils.getProperty(game.i18n.translations, TROOP_PREFIX) ?? {});

/**
 * Pairs as a select's or a box group's rows, the first of a label kept.
 * @param {[string, unknown][]} pairs
 * @returns {{value: string, label: string}[]}
 */
function troopRows(pairs) {
  /** @type {Map<string, string>} */
  const byLabel = new Map();
  for (const [value, label] of pairs) if (typeof label === "string" && !byLabel.has(label)) byLabel.set(label, value);
  return [...byLabel].map(([label, value]) => ({ value, label }));
}

/**
 * The controls of what the kit gives a creature it is put on: its troop type, its figures and a note.
 * @param {Document} doc
 * @param {KitStat | null | undefined} stat
 * @param {boolean} editable
 * @returns {HTMLElement[]}
 */
function statFields(doc, stat, editable) {
  const troop = make(doc, "select");
  troop.dataset.field = "stat.troop";
  const rows = kitTroops();
  const stored = stat?.troop ?? "";
  if (stored && rows.every((r) => r.value !== stored)) rows.unshift({ value: stored, label: stat?.label ?? stored });
  for (const { value, label } of [{ value: "", label: game.i18n.localize("ACKS-IMPORTER.organisation.noTroop") }, ...rows]) {
    const option = make(doc, "option", "", label);
    option.value = value;
    option.selected = value === stored;
    troop.append(option);
  }
  troop.disabled = !editable;
  const fields = [labelled(doc, say("kits.suit.stat.troop"), troop)];
  for (const key of [...FIGURES, "note"]) {
    const input = make(doc, "input");
    input.type = key === "note" ? "text" : "number";
    input.step = "any";
    input.value = stat?.[key] ?? "";
    input.disabled = !editable;
    input.dataset.field = `stat.${key}`;
    fields.push(labelled(doc, say(`kits.suit.stat.${key}`), input));
  }
  return [make(doc, "div", `${CLASS}__sub`, say("kits.suit.stat.heading")), make(doc, "p", `${CLASS}__hint`, say("kits.suit.stat.hint")), ...fields];
}

/**
 * The controls of how the kit is given: the creature that comes with it as a mount, typed or dropped, and whether its armour and one weapon go on at once.
 * @param {Document} doc
 * @param {Item} item
 * @param {Kit} kit
 * @param {boolean} editable
 * @param {string} mountName
 * @returns {HTMLElement[]}
 */
function givenFields(doc, item, kit, editable, mountName) {
  const mount = make(doc, "input");
  mount.type = "text";
  mount.value = kit.mount ?? "";
  mount.disabled = !editable;
  mount.dataset.field = "mount";
  mount.setAttribute("data-tooltip-text", say("kits.suit.mountHint"));
  const box = labelled(doc, say("kits.suit.mount"), mount);
  box.addEventListener("dragover", (event) => {
    event.preventDefault();
  });
  box.addEventListener("drop", (event) => {
    dropMount(event, item).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | kit mount drop failed`, error);
    });
  });
  const worn = make(doc, "input");
  worn.type = "checkbox";
  worn.checked = Boolean(kit.row);
  worn.disabled = !editable;
  worn.dataset.field = "row";
  const entry = make(doc, "label", `${CLASS}__check`);
  entry.append(worn, doc.createTextNode(` ${say("kits.suit.worn")}`));
  const named = kit.mount ? [make(doc, "p", `${CLASS}__hint`, mountName || say("kits.suit.mountGone"))] : [];
  return [box, ...named, entry];
}

/**
 * Take a creature dropped on the mount box as the kit's mount, by its cookbook id where it carries one.
 * @param {DragEvent} event
 * @param {Item} item
 */
async function dropMount(event, item) {
  /** @type {{type?: string, uuid?: string}} */
  const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
  if (data.type !== "Actor" || !data.uuid) return;
  event.preventDefault();
  event.stopPropagation();
  const actor = canWrite(item) ? await fromUuid(data.uuid) : null;
  if (!actor) {
    notifyGuidance("warn", say(canWrite(item) ? "kits.suit.dropGone" : "kits.suit.dropHeld"));
    return;
  }
  await item.update({ [`flags.${MODULE_ID}.${KIT_FLAG}.mount`]: cookbookId(actor) || actor.uuid });
}

/**
 * Write one control of the kit's stat side; a kit left with none of it stores null, as an offered bundle starts.
 * @param {Item} item
 * @param {string} flag
 * @param {string} key
 * @param {HTMLInputElement | HTMLSelectElement} target
 */
async function writeStat(item, flag, key, target) {
  /** @type {KitStat & Record<string, unknown>} */
  const stat = { ...kitIn(item)?.stat };
  if (key === "troop") Object.assign(stat, { troop: target.value, label: "selectedOptions" in target && target.value ? target.selectedOptions[0]?.textContent : "" });
  else if (key === "note") stat.note = target.value.trim();
  else stat[key] = target.value === "" ? null : Number(target.value);
  const says = [stat.troop, stat.note].some(Boolean) || FIGURES.some((k) => Number.isFinite(stat[k]));
  await item.update({ [`${flag}.stat`]: says ? { role: STANDARD_ROLE, cite: kitIn(item)?.cite ?? "", ...stat } : null });
}

/**
 * The Ranks vocabulary a kit's suits list from: the Role axis's ranks, then the two a kit alone lists
 * (`KIT_RANKS`, never the Role axis's, so no stack matches them).
 * @returns {{value: string, label: string}[]}
 */
export function rankChoices() {
  return [
    ...[STANDARD_ROLE, ...ROLE_ORDER].map((value) => ({ value, label: value === STANDARD_ROLE ? say("kits.suit.rankStandard") : (ROLE_LABELS[value] ?? value) })),
    ...KIT_RANKS.map((value) => ({ value, label: say(value === "guard" ? "kits.suit.rankGuard" : "kits.suit.rankLeader") })),
  ];
}

/**
 * The vocabulary of one suits group, as the world holds it. Ranks are the Role axis's, then the two a kit
 * alone lists (`KIT_RANKS`, never the Role axis's, so no stack matches them); troop types are
 * the organisation's troop axis (the importer's labels, the imported rows' keys), then the mercenary types; variants are the ones a
 * kit already lists, named by a family template that carries them. Where nothing is imported the group
 * lists only what the kit itself stores. A kit a shelf holds unloaded is read by `libraryHeld`, and the troop rows are loaded before the group is built (`registerKitSuits`).
 * @returns {{value: string, label: string}[]}
 */
function listed(key, app) {
  if (key === "roles") return rankChoices();
  if (key === "troops") {
    return [{ value: NO_TROOP, label: game.i18n.localize("ACKS-IMPORTER.organisation.noTroop") }, ...troopRows([...importedOrganisation().troops.rows.map((r) => [r.key, r.label]), ...hiredTroops()])];
  }
  const labels = variantLabels();
  const keys = new Set();
  for (const doc of libraryHeld("Item", isKitRow, { redraw: app })) for (const v of kitOf(doc)?.suits?.variants ?? []) keys.add(v);
  return [...keys].sort().map((value) => ({ value, label: labels.get(value) ?? value }));
}

/** The variant options the world's family templates carry, `{key: label}`, the first label a key is given. */
function variantLabels() {
  /** @type {Map<string, string>} */
  const labels = new Map();
  for (const actor of game.actors ?? []) {
    if (actor.type !== TEMPLATE_TYPE) continue;
    for (const option of (actor.system?.axes ?? []).find((a) => a.key === "variant")?.options ?? []) if (!labels.has(option.key)) labels.set(option.key, option.label);
  }
  return labels;
}

/**
 * The select beside the Variants box: the templates' variants the kit does not list, for a keyboard.
 * @param {Document} doc
 * @param {string[] | undefined} stored
 * @param {boolean} editable
 */
function variantPick(doc, stored, editable) {
  const have = new Set((stored ?? []).map((v) => v.trim().toLowerCase()));
  const select = make(doc, "select");
  select.dataset.field = "variantAdd";
  select.disabled = !editable;
  const blank = make(doc, "option", "", say("kits.suit.addBlank"));
  blank.value = "";
  select.append(blank);
  for (const [key, label] of [...variantLabels()].sort((a, b) => a[1].localeCompare(b[1]))) {
    if (have.has(key.trim().toLowerCase())) continue;
    const option = make(doc, "option", "", label || key);
    option.value = key;
    select.append(option);
  }
  return labelled(doc, say("kits.suit.addVariant"), select);
}

/** Add `variant` to the kit's own variant list; the sheet redraws from the write. */
async function addVariant(item, variant) {
  const flag = `flags.${MODULE_ID}.${KIT_FLAG}`;
  const stored = kitOf(item)?.suits?.variants ?? [];
  await item.update({ [`${flag}.suits.variants`]: [...stored, variant] });
}

/**
 * A creature dropped on the Variants box adds its stamped variant to the list. Only an Actor drop is taken,
 * any other is left to the sheet's own handling; a seat that may not write the kit is told so, a creature
 * stamped with no variant is refused in one line naming why, and a variant already listed adds no second row.
 */
function bindDrop(zone, item) {
  zone.addEventListener("dragover", (event) => event.preventDefault());
  zone.addEventListener("drop", async (event) => {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Actor" || !data.uuid) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      if (!canWrite(item)) return void notifyGuidance("warn", say("kits.suit.dropHeld"));
      const actor = await fromUuid(data.uuid);
      if (!actor) return void notifyGuidance("warn", say("kits.suit.dropGone"));
      const out = variantDrop(kitIn(item)?.suits?.variants, actor.flags?.[MODULE_ID]?.generated);
      if (out.kind === "none") notifyGuidance("warn", say("kits.suit.dropNone", { name: actor.name }));
      else if (out.kind === "have") ui.notifications.info(say("kits.suit.dropHave", { variant: out.variant }));
      else await addVariant(item, out.variant);
    } catch (error) {
      console.error(`${MODULE_ID} | kit variant drop failed`, error);
    }
  });
}

/**
 * The names a comma-separated box holds.
 * @param {string} typed
 * @returns {string[]}
 */
const namesIn = (typed) => typed.split(",").map((s) => s.trim()).filter(Boolean);

/**
 * Write one control's value onto the kit flag.
 * @param {Item} item
 * @param {string} field
 * @param {HTMLInputElement} target
 */
async function write(item, field, target) {
  const flag = `flags.${MODULE_ID}.${KIT_FLAG}`;
  if (field === "offer") {
    if (target.checked) await item.update({ [flag]: { stat: null, suits: { variants: [], roles: [], troops: [], tags: [] }, cite: "", unresolved: [] } });
    else await item.update({ [flag]: unset() });
  } else if (field === "variantAdd") {
    if (target.value) await addVariant(item, target.value);
  } else if (field === "notUnits") await item.update({ [`${flag}.suits.notUnits`]: namesIn(target.value) });
  else if (field === "mount") await item.update({ [`${flag}.mount`]: target.value.trim() || unset() });
  else if (field === "row") await item.update({ [`${flag}.row`]: target.checked ? HAND_ROW : unset() });
  else if (field === "unresolved") await item.update({ [`${flag}.unresolved`]: namesIn(target.value) });
  else if (field === "cite") {
    // The stat side carries the reference too, onto the creature the kit is put on.
    const cite = target.value.trim();
    await item.update({ [`${flag}.cite`]: cite, ...(kitIn(item)?.stat ? { [`${flag}.stat.cite`]: cite } : {}) });
  } else if (field.startsWith(STAT_FIELD)) await writeStat(item, flag, field.slice(STAT_FIELD.length), target);
  else if (field.startsWith("suits.")) {
    const ticked = [...target.closest("fieldset").querySelectorAll(`input[data-field="${field}"]`)].filter((box) => box.checked).map((box) => box.value);
    await item.update({ [`${flag}.${field}`]: ticked });
  }
}

/**
 * Wire the group's controls: each change is the group's own write and does not reach the sheet's form.
 * @param {HTMLElement} section
 * @param {Item} item
 */
function wire(section, item) {
  for (const el of /** @type {NodeListOf<HTMLInputElement>} */ (section.querySelectorAll("[data-field]"))) {
    el.addEventListener("change", (event) => {
      event.stopPropagation();
      write(item, el.dataset.field ?? "", el).catch((error) => console.error(`${MODULE_ID} | kit suits write failed`, error));
    });
  }
  return section;
}

/**
 * Register the render hooks that keep the kit group on every open bundle sheet.
 * The group lengthens its scroller, so the offset it was read at is taken before
 * the render and put back once the group is in again.
 */
export function registerKitSuits() {
  Hooks.on("preRenderApplicationV2", (app) => {
    try {
      if (!bundleOf(app)) return;
      const root = elementOf(app.element);
      const section = root?.querySelector(`.${CLASS}`);
      const scroller = section ? scrollerOf(section, root) : null;
      if (scroller) pendingScroll.set(app, scroller.scrollTop);
    } catch (error) {
      console.error(`${MODULE_ID} | kit suits scroll read failed`, error);
    }
  });

  Hooks.on("renderApplicationV2", (app, element) => {
    void injectSuits(app, element);
  });
}

/**
 * Draw the kit suits group into a bundle's sheet once the troop rows it lists are loaded.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 */
async function injectSuits(app, element) {
  try {
    /** @type {Item | null} */
    const item = bundleOf(app);
    const root = item ? elementOf(element) : null;
    if (!root) return;
    await monsterSets.generate.load();
    const ridden = await mountLabel(kitIn(item)?.mount);
    root.querySelector(`.${CLASS}`)?.remove();
    const host = findItemSheetHost(root);
    if (!host) return;
    const section = build(host.ownerDocument, item, app, ridden);
    host.appendChild(section);
    const saved = pendingScroll.get(app);
    pendingScroll.delete(app);
    const scroller = scrollerOf(section, root);
    if (scroller && saved > scroller.scrollTop) scroller.scrollTop = saved;
  } catch (error) {
    console.error(`${MODULE_ID} | kit suits injection failed`, error);
  }
}
