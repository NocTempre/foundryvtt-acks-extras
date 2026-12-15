/* global game */
/**
 * A hired unit's Command line (RR 169): who leads its bodies and how many each
 * leader has beside the most he can personally lead. The group sheet's Unit
 * section draws the lines; each is a leader of the unit's billed tree
 * (`billedGroups`), the bodies of every card counted to the officer of its own
 * card, else of the nearest card above, else to the employer (`commandByLeader`),
 * so a started chart's platoons are counted and not the empty card above them.
 * A unit with no employer is no hired unit and has no line. A command table that
 * is not imported leaves each limit "—" and no line over.
 *
 * Registered as the lib service `unit-command` (`of(group)`) when this file
 * loads, which the henchmen module's import does before any sheet opens.
 */
import { commandByLeader, commandStatus, isGroupActor } from "../../lib/group-logic.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import * as services from "../../lib/services.mjs";
import { billedGroups } from "./service-tree.mjs";
import { commandRungs } from "../rules/wages.mjs";
import { optCite } from "../rules/tables.mjs";
import { henchmenSets } from "../rules.mjs";
import { drawsServiceRow } from "../service-row.mjs";
import * as adapter from "../acks-adapter.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.command";
const loc = makeLoc(LANG_PREFIX);

/**
 * One leader of a unit as the line the sheet draws: `text` (the name, the level
 * and each arm's count beside its limit), `tip` (where the level and the limits
 * come from) and `over` (the unit is larger than he can personally lead). A
 * limit the command table does not give is "—".
 */
function lineOf({ leader, level, infantry, cavalry }, { name, rungs, cite }) {
  const status = commandStatus({ infantry, cavalry }, level, rungs);
  const unread = loc("noLimit");
  const arm = (n, cap, word) => loc("arm", { n, cap: cap ?? unread, arm: loc(word) });
  const arms = [];
  if (infantry > 0 || cavalry === 0) arms.push(arm(infantry, status?.rung?.infantry ?? null, "infantry"));
  if (cavalry > 0) arms.push(arm(cavalry, status?.rung?.cavalry ?? null, "cavalry"));
  return {
    key: leader || "employer",
    text: loc("line", { name, level, arms: arms.join(" · "), cite }),
    tip: loc(status ? "tip" : "tipUnread", { name, level, cite }),
    over: status?.over === true,
  };
}

/**
 * The Command lines of a hired unit, one per leader of its billed tree, or null
 * where `group` is not a hired unit (a group that has no employer).
 * @param {Actor} group
 * @returns {{key: string, text: string, tip: string, over: boolean}[]|null}
 */
export function unitCommandLines(group) {
  if (!isGroupActor(group) || !group.system?.unit?.employerUuid) return null;
  const employer = docOf(group.system.unit.employerUuid);
  const employerLevel = employer ? adapter.getLevel(employer) : null;
  const rungs = commandRungs();
  const cite = optCite("wages", "commandCapacity") ?? loc("cite");
  return commandByLeader(billedGroups(group), { employerLevel, employerUuid: group.system.unit.employerUuid }).map((leader) => {
    const who = leader.leader ? docOf(leader.leader) : employer;
    return lineOf(leader, { name: who?.name ?? loc(leader.leader ? "officer" : "employer"), rungs, cite });
  });
}

/**
 * Loads the wage and troop tables the group sheet's Command line and its stack
 * rows read, before the sheet draws, for a hired unit or a group with a stack
 * that draws a service row (`drawsServiceRow`); any other group loads nothing.
 * Never rejects.
 * @param {Actor} group
 * @returns {Promise<void>}
 */
async function readyForSheet(group) {
  if (!isGroupActor(group)) return;
  if (group.system?.unit?.employerUuid || (group.system?.stacks ?? []).some((stack) => drawsServiceRow(group, stack))) await henchmenSets.pay.load();
}

services.register("unit-command", { of: unitCommandLines, ready: readyForSheet });
