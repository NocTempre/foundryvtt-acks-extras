/* global fromUuidSync, game */
/**
 * The line a generated stack's row on the group sheet carries for what a body
 * of it costs a month in a hired unit, drawn from the figure the card stores
 * (`henchmen/unit-wage-figure.mjs`), so it reads no table.
 * Registered, with the other row controls, in lib's one `registerStackRowControl`
 * slot; its press types the wage over (`openWageDialog`). It is drawn only where the group, or a group
 * around it, has an employer, since no other group pays wages.
 */
import { MODULE_ID } from "./constants.mjs";
import { stackWage } from "../henchmen/unit-wage-figure.mjs";
import { openWageDialog } from "../henchmen/apps/wage-dialog.mjs";
import { groupAncestors } from "../lib/group-logic.mjs";
import { makeLoc } from "../lib/util.mjs";

const say = makeLoc("ACKS-MONSTERS");

/** Whether the group, or a group it stands inside, has an employer. */
function isPaid(group) {
  if (group?.system?.unit?.employerUuid) return true;
  return groupAncestors(group).some((uuid) => fromUuidSync(uuid)?.system?.unit?.employerUuid);
}

/**
 * The wage line of a stack's row, as a one-entry list for the row-control slot,
 * or null where the stack's group is paid by no one or the stack is no troop
 * line (its stored figure has no `troop`). A figure not read says so and what it needs.
 * @param {Actor} group
 * @param {object} stack
 * @returns {object[]|null}
 */
export function wageRowControls(group, stack) {
  if (!stack?.template?.snapshot?.flags?.[MODULE_ID]?.generated || !isPaid(group)) return null;
  const figure = stackWage(group, stack);
  if (!figure?.troop) return null;
  const wage = figure.troop;
  const press = game.user.isGM ? { label: say("wage.row.press"), tip: say("wage.row.pressTip"), press: () => openWageDialog(group, stack.key) } : { label: "", tip: "" };
  const control = { key: "wage", icon: "fa-solid fa-pen", variant: "", disabled: false, gate: "owner", ...press };
  if (figure.worked !== undefined) return [{ ...control, line: say("wage.row.line", { gp: figure.each }), lineTip: say("wage.tip.typed", { worked: figure.worked ?? "—" }) }];
  if (wage.each == null) return [{ ...control, line: say("wage.row.blank"), lineTip: say("wage.tip.blank") }];
  const cite = wage.cite || say("wage.noCite");
  const lineTip = wage.extra == null
    ? say("wage.tip.regular", { base: wage.base, cite })
    : say("wage.tip.elite", { base: wage.base, cite, extra: wage.extra, eliteCite: wage.eliteCite || say("wage.noCite") });
  return [{ ...control, line: say("wage.row.line", { gp: wage.each }), lineTip }];
}
