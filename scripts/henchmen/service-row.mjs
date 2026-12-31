/* global game, ui, foundry, fromUuidSync */
/**
 * The line a hired human stack's row on the group sheet carries for its kind and
 * its wage, and the Judge's Kind press that names a stack's troop type and kind.
 * Registered, with the other row controls, in lib's one `registerStackRowControl`
 * slot (`monsters/row-controls.mjs` composes the list). The line is drawn for the
 * group's owner on a stack of a mercenary company that no generator made; the
 * figure it shows is the one the payroll bills (`stackBodyWage`), so the sheet
 * and the bill cannot disagree, and a figure not stored reads "—".
 *
 * The press writes `service.{type, veteran, special}` and re-reads the stack's
 * base morale by the kind (`serviceFigures`); it never re-dresses the stack, whose
 * gear stays what it holds until the Kits window changes it. It is the Judge's
 * seat's and is checked again where it runs.
 */
import { MODULE_ID } from "./constants.mjs";
import { stackBodyWage } from "./engine/events.mjs";
import { stackWage } from "./unit-wage-figure.mjs";
import { TROOP_KINDS, kindOf, peopleOf, serviceFigures, serviceIn, serviceMorale, serviceOfKind, troopTypes } from "./rules/troops.mjs";
import { peopleName, troopTitle } from "./spec-label.mjs";
import { groupAncestors } from "../lib/group-logic.mjs";
import { PEOPLES, peopleIn, peopleKept } from "../lib/peoples.mjs";
import { openWageDialog } from "./apps/wage-dialog.mjs";
import { escape as esc, locOr, makeLoc } from "../lib/util.mjs";
import { henchmenSets, refuseFalse } from "./rules.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.group";
const loc = makeLoc(LANG_PREFIX);
const typeText = (type) => locOr(`ACKS-HENCHMEN.troop.${type}`, type);

/** Every troop type some people fights as. */
const everyType = () => [...new Set(PEOPLES.flatMap((people) => troopTypes(people)))];

/** Whether the group, or a group it stands inside, is a mercenary company's card. */
export function inMercenaryCompany(group) {
  const isOne = (g) => g?.system?.unit?.employerUuid && g.system.unit.category === "mercenary";
  return Boolean(isOne(group)) || groupAncestors(group).some((uuid) => isOne(fromUuidSync(uuid)));
}

/** Whether a stack draws a service row: not a generator's, and one that records a troop type or stands in a mercenary company. */
export function drawsServiceRow(group, stack) {
  if (stack?.template?.snapshot?.flags?.[MODULE_ID]?.generated) return false;
  return Boolean(stack?.service?.type) || inMercenaryCompany(group);
}

/**
 * The row line (and, for a Judge's seat, the Kind press) of a stack, as a
 * one-entry list for the row-control slot, or null where the stack is one a
 * generator made, or stands in no mercenary company and records no troop type.
 * @param {Actor} group
 * @param {object} stack
 * @returns {object[]|null}
 */
export function serviceRowControls(group, stack) {
  if (!drawsServiceRow(group, stack)) return null;
  const service = stack.service ?? {};
  const kind = kindOf(service);
  const each = stackBodyWage(group, stack);
  const wage = each === null || each === undefined ? loc("row.wageBlank") : loc("row.wage", { gp: each });
  const base = kind && kind !== "regular" ? loc("row.kindLine", { kind: loc(`kind.${kind}`), wage }) : wage;
  // A stack hired on an answer of élan (RR 162) says so on its line.
  const line = service.elan === true ? loc("row.elanLine", { line: base }) : base;
  const read = serviceFigures(service);
  const type = service.type ? typeText(service.type) : "";
  const worked = stackWage(group, stack)?.worked;
  let lineTip;
  if (worked !== undefined) lineTip = loc("row.tip.typed", { worked: worked ?? "—" });
  else if (!read) lineTip = loc("row.tip.noType");
  else if (!kind) lineTip = loc("row.tip.badKind");
  else if (each === null || each === undefined) lineTip = loc("row.tip.blank", { type, kind: loc(`kind.${kind}`), cite: loc(`row.page.${kind}`) });
  else if (read.extra !== null && read.extra !== undefined) lineTip = loc("row.tip.added", { type, kind: loc(`kind.${kind}`), base: read.base, extra: read.extra, cite: read.cite || loc("row.noCite"), extraCite: read.extraCite || loc("row.noCite") });
  else lineTip = loc("row.tip.read", { type, kind: loc(`kind.${kind}`), cite: read.cite || loc("row.noCite") });
  const judge = Boolean(game.user?.isGM);
  return [
    {
      key: "service",
      line,
      lineTip: service.elan === true ? `${lineTip} ${loc("row.tip.elan")}` : lineTip,
      label: judge ? loc("row.press") : "",
      tip: loc("row.pressTip"),
      icon: "fa-solid fa-handshake acks-extras-gi--shaking-hands",
      variant: "",
      disabled: false,
      gate: "owner",
      press: () => openKindDialog(group, stack.key),
    },
    ...(judge ? [{ key: "serviceWage", line: "", lineTip: "", label: loc("row.wagePress"), tip: loc("row.wagePressTip"), icon: "fa-solid fa-pen", variant: "", disabled: false, gate: "owner", press: () => openWageDialog(group, stack.key) }] : []),
  ];
}

/**
 * Ask the Judge which troop type and kind a stack is, then write them. The stack
 * is read again where the answer lands, and a seat that is not the Judge's is
 * refused there whatever drew the button.
 * @param {Actor} group
 * @param {string} stackKey
 * @returns {Promise<boolean>} whether a change was written
 */
export const openKindDialog = henchmenSets.wages.command(async (group, stackKey) => {
  if (!game.user.isGM) return false;
  const stack = group.system.stackOf(stackKey);
  if (!stack) return false;
  const people = peopleOf(serviceIn(stack));
  const types = everyType();
  if (stack.service?.type && !types.includes(stack.service.type)) types.unshift(stack.service.type);
  const option = (value, text, on) => `<option value="${esc(value)}"${on ? " selected" : ""}>${esc(text)}</option>`;
  const content = `<div class="acks-henchmen-service-kind">
      <p class="hint">${esc(loc("row.pressHint"))}</p>
      <div class="form-group"><label for="hsk-type">${esc(loc("row.typeLabel"))}</label>
        <select id="hsk-type" name="type" data-tooltip-text="${esc(loc("row.typeTip"))}">${types.map((t) => option(t, typeText(t), t === stack.service?.type)).join("")}</select></div>
      <div class="form-group"><label for="hsk-people">${esc(loc("row.people"))}</label>
        <select id="hsk-people" name="people">${PEOPLES.map((p) => option(p, peopleName(p), p === people)).join("")}</select></div>
      <div class="form-group"><label for="hsk-kind">${esc(loc("colKind"))}</label>
        <select id="hsk-kind" name="kind" data-tooltip-text="${esc(loc("kindTipJudge"))}">${TROOP_KINDS.map((k) => option(k, loc(`kind.${k}`), k === kindOf(stack.service))).join("")}</select></div>
    </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--slim"],
    window: { title: loc("row.pressTitle"), resizable: true },
    content,
    ok: {
      label: loc("row.apply"),
      callback: (_event, /** @type {HTMLButtonElement} */ button) => {
        const said = (/** @type {string} */ name) => /** @type {HTMLSelectElement | null | undefined} */ (button.form?.querySelector(`[name="${name}"]`))?.value ?? "";
        return { type: said("type"), kind: said("kind"), people: said("people") };
      },
    },
  });
  if (!picked?.type) return false;
  return setStackKind(group, stackKey, picked);
}, { refuse: refuseFalse });

/**
 * Write a stack's troop type, people and kind (`service.type`, `people`, `veteran`, `special`) and
 * its base morale by that kind, null where the kind's figure is not stored. Only
 * the Judge's seat writes it; a stack that is gone, a type neither the tables nor
 * the stack already holds or a kind that is none leaves the stack as it was.
 * @param {Actor} group
 * @param {string} stackKey
 * @param {{type: string, kind: string, people?: string}} pick
 * @returns {Promise<boolean>} whether a change was written
 */
export const setStackKind = henchmenSets.wages.command(async (group, stackKey, /** @type {{type: string, kind: string, people?: string}} */ { type, kind, people }) => {
  if (!game.user.isGM) return false;
  const held = /** @type {{service?: import("./rules/troops.mjs").Service, template?: {label?: string}} | null} */ (group.system.stackOf(stackKey));
  if (!held || !TROOP_KINDS.includes(kind) || ![...everyType(), held.service?.type].includes(type)) {
    notifyGuidance("warn", loc("row.refused"));
    return false;
  }
  const { people: before, ...rest } = serviceIn(held);
  const of = peopleIn(people ?? before);
  const service = { ...rest, type, ...serviceOfKind(kind), ...peopleKept(of) };
  const baseMorale = serviceMorale(service);
  const renamed = held.template?.label === troopTitle(held.service?.type ?? "", peopleIn(before));
  const groups = globalThis.acksExtras?.lib?.groups;
  if (!groups?.patchStack) return false;
  return groups.patchStack(group, stackKey, (/** @type {{service: object, template: {label: string}, baseMorale: number | null}} */ s) => {
    s.service = service;
    if (renamed) s.template.label = troopTitle(type, of);
    s.baseMorale = baseMorale;
  });
}, { refuse: refuseFalse });
