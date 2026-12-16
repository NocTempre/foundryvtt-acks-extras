/**
 * The party's groups: named lists of the actors a player or the Judge keeps
 * together, stored at the formation record's root as `subgroups` so they stand
 * through every travel mode and every move of the marching order.
 *
 * A group is `{ id, name, members: [{ actorId, roles }] }`. It names actor ids
 * and never hangs off `members[]`, because dropping a member drops its record
 * and a group must outlive that: an actor named in a group and absent from
 * `members` is "left out", and `roles` on its entry are the roles it held when
 * it left, kept so a bring-in can hand them back. While an actor is a member its
 * live roles are the member's, and the entry's list is empty. An actor is in one
 * group at most; a group's order is the order of its list, and the order of the
 * groups is the list's. Nothing here reads or writes the marching order.
 *
 * Pure over a record: no Foundry document, no write. Readers take a record that
 * has no `subgroups` (every record made before this) as holding none. A mutator
 * works on a record `patchFormation` hands it, inside the ledger's lock, and
 * answers whether it changed anything. Ownership and the party's other
 * refusals are `membership.mjs`'s; the writes are `party-press.mjs`'s.
 */
import { ROLES } from "./constants.mjs";

/** Longest group name, in characters. */
export const SUBGROUP_NAME_MAX = 40;
/** Most groups one party holds. */
export const SUBGROUPS_MAX = 24;
/** Most actors one group names. */
export const SUBGROUP_MEMBERS_MAX = 64;

const ROLE_KEYS = new Set(Object.values(ROLES));
const isRole = (role) => typeof role === "string" && ROLE_KEYS.has(role);

/**
 * A group name as stored: whitespace collapsed, cut to `SUBGROUP_NAME_MAX`.
 * @param {*} name
 * @returns {string} empty where `name` holds no text
 */
export function cleanSubgroupName(name) {
  if (typeof name !== "string") return "";
  return name.replaceAll(/\s+/g, " ").trim().slice(0, SUBGROUP_NAME_MAX).trim();
}

/**
 * The record's groups as well-formed copies: an entry with no id is skipped, an
 * actor named twice keeps its first place, and a role that is no role is
 * dropped. Never the stored objects, so a caller may keep or change them.
 * @param {object|null} record
 * @returns {{id: string, name: string, members: {actorId: string, roles: string[]}[]}[]}
 */
export function subgroupsOf(record) {
  const seen = new Set();
  const ids = new Set();
  const groups = [];
  for (const raw of Array.isArray(record?.subgroups) ? record.subgroups : []) {
    if (typeof raw?.id !== "string" || !raw.id || ids.has(raw.id)) continue;
    ids.add(raw.id);
    const members = [];
    for (const entry of Array.isArray(raw.members) ? raw.members : []) {
      if (typeof entry?.actorId !== "string" || !entry.actorId || seen.has(entry.actorId)) continue;
      seen.add(entry.actorId);
      members.push({ actorId: entry.actorId, roles: [...new Set((Array.isArray(entry.roles) ? entry.roles : []).filter(isRole))] });
    }
    groups.push({ id: raw.id, name: typeof raw.name === "string" ? raw.name : "", members });
  }
  return groups;
}

/** The group naming this actor, or null. */
export function subgroupOf(record, actorId) {
  return subgroupsOf(record).find((g) => g.members.some((m) => m.actorId === actorId)) ?? null;
}

/**
 * The role a place in the train gives: the first group's members scout, and the
 * last group's guard the rear when there is more than one group. Read off the
 * record's order, so a press decides it against the record as it stands.
 * @param {object|null} record
 * @param {string} groupId
 * @returns {string|null} a role key, or null for a place that gives none
 */
export function placeRole(record, groupId) {
  const groups = subgroupsOf(record);
  const at = groups.findIndex((g) => g.id === groupId);
  if (at === -1) return null;
  if (at === 0) return ROLES.SCOUT;
  return at === groups.length - 1 ? ROLES.REARGUARD : null;
}

/**
 * The actors some group names that the party does not hold: those left out. A
 * blank cell and a summon's minted row id are members' business and never
 * appear here, since they are never named.
 * @returns {{groupId: string, actorId: string, roles: string[]}[]}
 */
export function leftOutOf(record) {
  const held = new Set((record?.members ?? []).filter((m) => m?.actorId).map((m) => m.actorId));
  return subgroupsOf(record).flatMap((g) => g.members.filter((m) => !held.has(m.actorId)).map((m) => ({ groupId: g.id, actorId: m.actorId, roles: m.roles })));
}

/* -------------------------------------------- */
/*  Mutators — a record inside the ledger's lock */
/* -------------------------------------------- */

/** The record's groups, normalized in place and returned; the list a mutator edits. */
function listOf(draft) {
  draft.subgroups = subgroupsOf(draft);
  return draft.subgroups;
}

/** The stored entry naming this actor, or null; reads the raw list so it never creates one. */
function entryIn(draft, actorId) {
  for (const group of Array.isArray(draft?.subgroups) ? draft.subgroups : []) {
    const entry = (Array.isArray(group?.members) ? group.members : []).find((m) => m?.actorId === actorId);
    if (entry) return entry;
  }
  return null;
}

/**
 * Start a group.
 * @param {object} draft
 * @param {{id: string, name: string, actorIds?: string[]}} spec  `id` is minted by the caller; the actors are placed (out of any other group)
 * @returns {object|null} the group, or null when the name is empty, the id is spent or the party holds the most groups
 */
export function makeSubgroup(draft, { id, name, actorIds = [] }) {
  const clean = cleanSubgroupName(name);
  const groups = listOf(draft);
  if (!clean || !id || groups.length >= SUBGROUPS_MAX || groups.some((g) => g.id === id)) return null;
  const group = { id, name: clean, members: [] };
  groups.push(group);
  for (const actorId of [...new Set(actorIds)].slice(0, SUBGROUP_MEMBERS_MAX)) placeInSubgroup(draft, id, actorId);
  return group;
}

/** Rename a group. @returns {boolean} whether it changed */
export function renameSubgroup(draft, groupId, name) {
  const clean = cleanSubgroupName(name);
  const group = listOf(draft).find((g) => g.id === groupId);
  if (!group || !clean || group.name === clean) return false;
  group.name = clean;
  return true;
}

/** Delete a group; its actors stay in the party and in no group. @returns {boolean} whether it existed */
export function dropSubgroup(draft, groupId) {
  const groups = listOf(draft);
  const at = groups.findIndex((g) => g.id === groupId);
  if (at === -1) return false;
  groups.splice(at, 1);
  return true;
}

/**
 * Order the groups: those named first, in the order given, then the rest as they
 * stood. An id that names no group is skipped.
 * @returns {boolean} whether the order changed
 */
export function orderSubgroups(draft, ids) {
  const groups = listOf(draft);
  const byId = new Map(groups.map((g) => [g.id, g]));
  const first = [...new Set(ids)].map((id) => byId.get(id)).filter(Boolean);
  const next = [...first, ...groups.filter((g) => !first.includes(g))];
  if (next.every((g, i) => g === groups[i])) return false;
  draft.subgroups = next;
  return true;
}

/**
 * Put an actor in a group, at `index` or at the end, out of whatever group
 * named it; its saved roles go with it.
 * @returns {boolean} false when the group does not exist or is full
 */
export function placeInSubgroup(draft, groupId, actorId, { index = null } = {}) {
  const groups = listOf(draft);
  const target = groups.find((g) => g.id === groupId);
  if (!target || !actorId) return false;
  let roles = [];
  for (const group of groups) {
    const at = group.members.findIndex((m) => m.actorId === actorId);
    if (at === -1) continue;
    roles = group.members[at].roles;
    group.members.splice(at, 1);
  }
  if (target.members.length >= SUBGROUP_MEMBERS_MAX) return false;
  const entry = { actorId, roles };
  const at = Number.isInteger(index) ? Math.max(0, Math.min(index, target.members.length)) : target.members.length;
  target.members.splice(at, 0, entry);
  return true;
}

/** Take an actor out of its group; the party keeps it. @returns {boolean} whether a group named it */
export function unplaceFromSubgroup(draft, actorId) {
  let found = false;
  for (const group of listOf(draft)) {
    const at = group.members.findIndex((m) => m.actorId === actorId);
    if (at === -1) continue;
    group.members.splice(at, 1);
    found = true;
  }
  return found;
}

/**
 * Keep the roles a member holds on the entry that names it, as the member
 * leaves, so a bring-in can hand them back. A member in no group has none to
 * keep. Touches only an entry that exists.
 * @returns {boolean} whether an entry took them
 */
export function saveSubgroupRoles(draft, actorId, roles) {
  const entry = entryIn(draft, actorId);
  if (!entry) return false;
  entry.roles = [...new Set((roles ?? []).filter(isRole))];
  return true;
}

/**
 * The roles an actor's entry kept, as a member joins: those `allowed` says the
 * actor may take up (its kit is carried), in the order saved. The entry is
 * emptied either way, since what a bring-in could not restore is not kept for
 * a later one.
 * @param {object} draft
 * @param {string} actorId
 * @param {(role: string) => boolean} allowed
 * @returns {string[]}
 */
export function takeSubgroupRoles(draft, actorId, allowed) {
  const entry = entryIn(draft, actorId);
  if (!entry) return [];
  const kept = (Array.isArray(entry.roles) ? entry.roles : []).filter((role) => isRole(role) && allowed(role));
  entry.roles = [];
  return [...new Set(kept)];
}
