/* global game */
/**
 * The party's groups as the Order tab draws them (the Company tab in a city
 * stay: one template): the strip of groups above the marching order, and the
 * group cell each member row carries. Read from the record's groups
 * (`subgroups.mjs`) for the viewing user, and the controls each draws are the
 * ones `membership.mjs`'s group refusals would let this user press: a control
 * with no owner behind it is not drawn, and the group reads as text.
 *
 * Nothing here writes; the presses are `party-press.mjs`'s and the handlers are
 * `subgroup-actions.mjs`'s.
 */
import { makeLoc } from "../lib/util.mjs";
import { isSummonMember } from "./formation-model.mjs";
import { mayActOn, partyHolding, subgroupEditRefusal, subgroupMakeRefusal, subgroupRemoveRefusal } from "./membership.mjs";
import { SUBGROUP_NAME_MAX, leftOutOf, subgroupsOf } from "./subgroups.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The actor's name, or the words for an actor that no longer exists. */
const nameOf = (actorId) => game.actors.get(actorId)?.name ?? loc("subgroup.gone");

/**
 * One actor a group names that the party does not hold. A Judge may bring one
 * in out of another party; any other seat only one that no party holds.
 */
function outRow(formation, actorId, user) {
  const actor = game.actors.get(actorId);
  const holding = partyHolding(actorId);
  return {
    actorId,
    name: nameOf(actorId),
    withParty: holding?.name ?? "",
    canBring: Boolean(actor) && mayActOn(user, actorId) && (!holding || Boolean(user.isGM)),
    canDrop: !subgroupRemoveRefusal(formation, actorId, user),
  };
}

/**
 * The strip: every group with its counts, the actors it has left out and the
 * controls this user may press, and whether a new group may be named.
 * @param {object} formation
 * @param {User} user
 * @returns {{show: boolean, canMake: boolean, disabled: boolean, nameMax: number, list: object[]}}
 *   `disabled` is true on a seat with no Judge connected, where no press can land
 */
export function buildGroupsView(formation, user) {
  const groups = subgroupsOf(formation);
  const outByGroup = Map.groupBy(leftOutOf(formation), (entry) => entry.groupId);
  const held = new Set((formation.members ?? []).filter((m) => m?.actorId).map((m) => m.actorId));
  const canMake = !subgroupMakeRefusal(formation, user);
  const list = groups.map((group) => {
    const here = group.members.filter((m) => held.has(m.actorId));
    const out = (outByGroup.get(group.id) ?? []).map((entry) => outRow(formation, entry.actorId, user));
    const canLeaveAll = here.some((m) => mayActOn(user, m.actorId));
    const canBringAll = out.some((row) => row.canBring);
    const canEdit = !subgroupEditRefusal(formation, group, user);
    const names = group.members.map((m) => nameOf(m.actorId)).join(", ");
    return {
      id: group.id,
      name: group.name,
      here: here.length,
      out,
      canLeaveAll,
      canBringAll,
      canEdit,
      names,
      readOnly: Boolean(names) && !canLeaveAll && !canBringAll && !canEdit,
    };
  });
  return { show: canMake || list.length > 0, canMake, disabled: !user.isGM && !game.users?.activeGM, nameMax: SUBGROUP_NAME_MAX, list };
}

/**
 * The group cell of one member row: the group that names the actor, and, where
 * this user may place the actor, the choices a select offers. Null for a
 * summon, which is never grouped, and for a row with neither a group to show
 * nor one to put the actor in.
 * @param {object} formation
 * @param {{list: object[]}} view  `buildGroupsView`'s answer
 * @param {object} member  the record's member
 * @param {boolean} canPlace  whether this user may group this actor
 */
export function memberGroupCell(formation, view, member, canPlace) {
  if (!member?.actorId || isSummonMember(member)) return null;
  const group = subgroupsOf(formation).find((g) => g.members.some((m) => m.actorId === member.actorId)) ?? null;
  const place = canPlace && view.list.length > 0;
  if (!group && !place) return null;
  return {
    actorId: member.actorId,
    actorName: nameOf(member.actorId),
    id: group?.id ?? "",
    name: group?.name ?? "",
    canPlace: place,
    choices: place ? view.list.map((g) => ({ id: g.id, label: g.name, selected: g.id === group?.id })) : [],
  };
}
