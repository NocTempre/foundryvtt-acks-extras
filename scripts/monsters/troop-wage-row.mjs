/* global fromUuidSync */
/**
 * The line a generated stack's row on the group sheet carries for what a body
 * of it costs a month in a hired unit (`troop-wage.mjs` decides the figure).
 * Registered, with the other row controls, in lib's one `registerStackRowControl`
 * slot; the line has no press. It is drawn only where the group, or a group
 * around it, has an employer, since no other group pays wages.
 */
import { MODULE_ID } from "./constants.mjs";
import { importedKits } from "./kits.mjs";
import { importedOrganisation } from "./organisation.mjs";
import { troopWage } from "./troop-wage.mjs";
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
 * line (`troopWage` answers null). A figure not read says so and what it needs.
 * @param {Actor} group
 * @param {object} stack
 * @returns {object[]|null}
 */
export function wageRowControls(group, stack) {
  if (!stack?.template?.snapshot?.flags?.[MODULE_ID]?.generated || !isPaid(group)) return null;
  const kits = importedKits();
  const org = importedOrganisation().organisation;
  const wage = troopWage(stack, { troops: kits.troops, figures: org.figures });
  if (!wage) return null;
  const control = { key: "wage", label: "", tip: "", icon: "", variant: "", disabled: false, gate: "owner" };
  if (wage.each == null) return [{ ...control, line: say("wage.row.blank"), lineTip: say("wage.tip.blank") }];
  const cite = kits.troopsCite || say("wage.noCite");
  const lineTip = wage.extra == null
    ? say("wage.tip.regular", { base: wage.base, cite })
    : say("wage.tip.elite", { base: wage.base, cite, extra: wage.extra, eliteCite: org.cite || say("wage.noCite") });
  return [{ ...control, line: say("wage.row.line", { gp: wage.each }), lineTip }];
}
