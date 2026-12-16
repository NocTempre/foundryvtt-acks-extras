/* global game, CONFIG */
/**
 * The journey's Train tab as columns: each of the party's groups
 * (`subgroups.mjs`) drawn as one column of cards, the members the groups do not
 * name in a last column, and under each column the carriers its members ride
 * on. Read for the viewing user from the record and from what the actors
 * already store; nothing here writes. The presses are `party-press.mjs`'s, the
 * handlers and the drag are `train-actions.mjs`'s, and the strip's own
 * handlers (`subgroup-actions.mjs`) serve the controls a column shares with it.
 *
 * A column is a group, so its place is the group's place: the first column is
 * the front, and the last is the rear when there is more than one. A card is
 * an actor a group names or a member in no group, and it carries the controls
 * its user may press on that actor (`membership.mjs`'s refusals), so a card
 * with no owner behind it is drawn bare. A carrier is never stored in a
 * group: a row under a column is read from its members' attachments, and only
 * a vehicle row, or a vehicle that is itself a member, takes a drop.
 */
import { makeLoc } from "../lib/util.mjs";
import { ANIMAL_TYPE } from "../lib/constants.mjs";
import { hirelingKind, inService } from "../lib/actor-read.mjs";
import { ATTACH_ROLES, attachedTo, attachmentOf, carrierChain, carrierOf } from "../lib/attachment.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { ROLE_LABELS, ROLE_ORDER } from "./constants.mjs";
import { isSummonMember } from "./formation-model.mjs";
import { subgroupPlaceRefusal, subgroupRemoveRefusal } from "./membership.mjs";
import { subgroupsOf } from "./subgroups.mjs";

const loc = makeLoc("ACKS-FORMATION");

/**
 * The standing tags an actor wears, read from what it already stores and never
 * typed: a vehicle, stock (the animal sub-type, dashed), a hireling by core's
 * retainer category, or a character a player owns.
 * @returns {{label: string, dashed?: boolean}[]}
 */
function tagsOf(actor) {
  if (!actor) return [];
  if (actor.type === VEHICLE_TYPE) return [{ label: loc("train.tag.vehicle") }];
  if (actor.type === ANIMAL_TYPE) return [{ label: loc("train.tag.stock"), dashed: true }];
  if (inService(actor)) {
    const key = CONFIG.ACKS?.hireling_categories?.[hirelingKind(actor)];
    return key ? [{ label: game.i18n.localize(key) }] : [];
  }
  return actor.type === "character" && actor.hasPlayerOwner ? [{ label: loc("train.tag.pc") }] : [];
}

/** What a card says of its actor's ride: the role it holds and the carrier, or "". */
function rideOf(actor) {
  const at = attachmentOf(actor);
  const carrier = at ? carrierOf(actor) : null;
  return at && carrier ? `${game.i18n.localize(ATTACH_ROLES[at.role].label)} · ${carrier.name}` : "";
}

/**
 * The carriers under a column's members that no card stands for, one row each
 * and each only once across the columns: the cart a torchbearer sits in, the
 * mule's own wagon. A vehicle row takes a drop; any other carrier is a name.
 */
function carrierRows(actors, cardIds, shown) {
  const rows = [];
  for (const actor of actors) {
    for (const carrier of carrierChain(actor)) {
      if (cardIds.has(carrier.id) || shown.has(carrier.uuid)) continue;
      shown.add(carrier.uuid);
      const vehicle = carrier.type === VEHICLE_TYPE;
      const team = vehicle ? attachedTo(carrier, "draft").map((a) => a.name) : [];
      rows.push({
        uuid: carrier.uuid,
        name: carrier.name,
        tags: tagsOf(carrier),
        sub: team.length ? loc("train.drawnBy", { names: team.join(", ") }) : "",
        vehicleUuid: vehicle ? carrier.uuid : "",
      });
    }
  }
  return rows;
}

/**
 * The Train's columns for one user.
 * @param {object} formation
 * @param {User} user
 * @param {object} strip  `buildGroupsView`'s answer: each group's counts, left-out rows and permitted controls
 * @returns {{canMake: boolean, disabled: boolean, nameMax: number, hasGroups: boolean, vehicles: {uuid: string, name: string}[], list: object[]}}
 *   `list` is the groups in order and then the members in none, which has `loose: true` and no id
 */
export function buildTrainColumns(formation, user, strip) {
  const groups = subgroupsOf(formation);
  const members = new Map((formation.members ?? []).filter((m) => m?.actorId && !m.blank && !isSummonMember(m)).map((m) => [m.actorId, m]));
  const grouped = new Set(groups.flatMap((g) => g.members.map((m) => m.actorId)));
  const stripBy = new Map(strip.list.map((entry) => [entry.id, entry]));
  const actorIdsOf = (col) => col.map((e) => e.actorId);
  const loose = [...members.keys()].filter((id) => !grouped.has(id));
  const columns = [
    ...groups.map((g, at) => ({ group: g, at, ids: actorIdsOf(g.members) })),
    { group: null, at: groups.length, ids: loose },
  ];
  const cardIds = new Set(columns.flatMap((c) => c.ids.map((id) => game.actors.get(id)?.id).filter(Boolean)));

  const vehicles = new Map();
  for (const id of cardIds) {
    const actor = game.actors.get(id);
    if (actor?.type === VEHICLE_TYPE) vehicles.set(actor.uuid, { uuid: actor.uuid, name: actor.name });
  }
  const shown = new Set();
  const list = columns.map(({ group, at, ids }) => {
    const entry = group ? stripBy.get(group.id) : null;
    const actors = [];
    const cards = ids.map((actorId) => {
      const actor = game.actors.get(actorId) ?? null;
      const member = members.get(actorId) ?? null;
      if (actor && member) actors.push(actor);
      const out = entry?.out.find((row) => row.actorId === actorId) ?? null;
      const placeNo = actor ? subgroupPlaceRefusal(formation, actorId, user) : { key: "gone" };
      return {
        actorId,
        name: actor?.name ?? loc("subgroup.gone"),
        tags: tagsOf(actor),
        roles: member ? ROLE_ORDER.filter((r) => member.roles?.includes(r)).map((r) => game.i18n.localize(ROLE_LABELS[r])) : [],
        out: Boolean(out),
        withParty: out?.withParty ?? "",
        canBring: Boolean(out?.canBring),
        canPlace: !placeNo,
        canDrop: Boolean(group) && !subgroupRemoveRefusal(formation, actorId, user),
        current: group?.id ?? "",
        ride: member && actor ? rideOf(actor) : "",
        rideUuid: member && actor ? attachmentOf(actor)?.uuid ?? "" : "",
        canRide: !placeNo && Boolean(member) && (!formation.combat?.active || Boolean(user.isGM)),
        vehicleUuid: actor?.type === VEHICLE_TYPE ? actor.uuid : "",
      };
    });
    const rows = carrierRows(actors, cardIds, shown);
    for (const row of rows) if (row.vehicleUuid) vehicles.set(row.uuid, { uuid: row.uuid, name: row.name });
    return {
      id: group?.id ?? "",
      loose: !group,
      name: group?.name ?? loc("train.notGrouped"),
      position: group ? (at === 0 ? loc("train.front") : at === groups.length - 1 ? loc("train.rear") : "") : "",
      here: cards.filter((c) => !c.out).length,
      outCount: entry?.out.length ?? 0,
      canEarlier: Boolean(group) && strip.canMake && at > 0,
      canLater: Boolean(group) && strip.canMake && at < groups.length - 1,
      canLeaveAll: Boolean(entry?.canLeaveAll),
      canBringAll: Boolean(entry?.canBringAll),
      canEdit: Boolean(entry?.canEdit),
      readOnly: Boolean(entry?.readOnly),
      names: entry?.names ?? "",
      cards,
      rows,
    };
  });

  const targets = [...vehicles.values()];
  const choices = groups.map((g) => ({ id: g.id, name: g.name }));
  for (const column of list) {
    for (const card of column.cards) {
      card.choices = choices.map((choice) => ({ ...choice, selected: choice.id === card.current }));
      card.rides = card.canRide
        ? targets.filter((v) => v.uuid !== card.vehicleUuid).map((v) => ({ ...v, selected: v.uuid === card.rideUuid }))
        : [];
      card.rideSelect = card.rides.length > 0 || (card.canRide && Boolean(card.ride));
    }
  }
  return {
    canMake: strip.canMake,
    disabled: strip.disabled,
    nameMax: strip.nameMax,
    hasGroups: groups.length > 0,
    vehicles: targets,
    list: list.filter((column) => !column.loose || column.cards.length || groups.length),
  };
}
