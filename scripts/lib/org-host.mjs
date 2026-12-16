// @ts-check
/* global Hooks, game */
/**
 * The world's reading of the organisation chart (docs/lib/ORGANISATION.md): which
 * actors host a chart, the one reader `orgHostOf` that answers which host and row a
 * holder stands on, and the morale part a group takes from the units above it.
 * Reads only, and loads under the group data model, so it imports nothing that
 * writes (`org.mjs` is the writer) and nothing that imports the group's model.
 */
import { MODULE_ID } from "./constants.mjs";
import { isGroupActor } from "./group-logic.mjs";
import { isOfficerUp, moraleFromAbove, nodesOf, officerPartValue, preferredHost } from "./org-tree-logic.mjs";
import { ORG_GEN_FLAG } from "./org-write-logic.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { docOf } from "./util.mjs";

/** @typedef {import("./org-tree-logic.mjs").UnitRow} UnitRow */
/** @typedef {import("./org-tree-logic.mjs").UnitRowSource} UnitRowSource */

/**
 * An actor as the chart readers take it: a faction or a group, whose `system` carries `units` and `unit`.
 * @typedef {object} ChartActor
 * @property {string | null} [uuid]
 * @property {string} [type]
 * @property {boolean} [isToken]
 * @property {{baseActor?: ChartActor | null} | null} [token]
 * @property {unknown} [system]
 * @property {unknown} [flags]
 */

/**
 * The rows an actor stores in `system.units`, as they stand.
 * @param {ChartActor | null | undefined} host
 * @returns {UnitRowSource[]}
 */
function storedUnits(host) {
  const system = host?.system;
  const list = isRecord(system) ? system["units"] : null;
  /** @type {unknown[]} */
  const rows = Array.isArray(list) ? list : [];
  return /** @type {UnitRowSource[]} */ (rows);
}

/**
 * The rows an actor hosts, as plain objects: a faction's or a group's `units`.
 * @param {ChartActor | null | undefined} host
 * @returns {UnitRow[]}
 */
export function unitsOf(host) {
  return storedUnits(host).map((r) => structuredClone(r.toObject?.() ?? r));
}

/**
 * The rows an actor hosts as they stand, uncopied: for a read that only looks (a count,
 * a key). Nothing is written through them; a caller that keeps or changes a row takes
 * `unitsOf`.
 * @param {ChartActor | null | undefined} host
 * @returns {UnitRowSource[]}
 */
export function liveUnitsOf(host) {
  return storedUnits(host);
}

/**
 * The record a Roll whose top unit is the host left on it (`ORG_GEN_FLAG`): the template, variant, rules,
 * trait, tier and leader role a top unit's row would have carried. A plain copy, or null where the host
 * holds none.
 * @param {ChartActor | null | undefined} host
 * @returns {object|null}
 */
export function hostGenOf(host) {
  const flags = host?.flags;
  const scope = isRecord(flags) ? flags[MODULE_ID] : null;
  const gen = isRecord(scope) ? scope[ORG_GEN_FLAG] : null;
  return gen && typeof gen === "object" ? structuredClone(gen) : null;
}

/**
 * Every world actor holding at least one chart row, a faction or a group alike.
 * @returns {Actor.Stored[]}
 */
export function orgHosts() {
  const actors = typeof game === "undefined" ? undefined : game.actors;
  /** @type {Actor.Stored[]} */
  const hosts = [];
  if (typeof actors?.[Symbol.iterator] !== "function") return hosts;
  for (const actor of actors) if (liveUnitsOf(actor).length > 0) hosts.push(actor);
  return hosts;
}

/**
 * Every chart row on every host, flat, in the shape the locations view reads.
 * @returns {{hostUuid: string, key: string, parentKey: string, label: string, holderUuid: string, hidden: boolean}[]}
 */
export function chartRows() {
  return orgHosts().flatMap((host) => unitsOf(host).map((r) => ({
    hostUuid: host.uuid,
    key: r.key,
    parentKey: r.parentKey ?? "",
    label: r.label ?? "",
    holderUuid: r.holderUuid ?? "",
    hidden: Boolean(r.hidden),
  })));
}

/* -------------------------------------------- */
/*  The reverse index                            */
/* -------------------------------------------- */

/**
 * holder uuid → the rows naming it, `{hostUuid, key}`. A CACHE, never truth: every
 * hit is read again against the host's own rows and the holder itself, so a stale
 * index costs a wasted lookup and never a wrong answer. Dropped whole whenever a
 * chart may have changed, and rebuilt on the next read.
 * @type {Map<string, {hostUuid: string, key: string}[]> | null}
 */
let index = null;

/**
 * The reverse index over every host's rows.
 * @returns {Map<string, {hostUuid: string, key: string}[]>}
 */
function buildIndex() {
  /** @type {Map<string, {hostUuid: string, key: string}[]>} */
  const map = new Map();
  for (const host of orgHosts()) {
    for (const row of unitsOf(host)) {
      if (!row.key || !row.holderUuid) continue;
      const hits = map.get(row.holderUuid) ?? [];
      hits.push({ hostUuid: host.uuid, key: row.key });
      map.set(row.holderUuid, hits);
    }
  }
  return map;
}

const invalidate = () => {
  index = null;
};

/**
 * The host and row a holder stands on. Reads affiliation and never location: a
 * group on a map or inside another group answers by the chart that names it. A
 * holder the world no longer answers for reads empty, and so does a host that is
 * gone. Where a row stands on two hosts, between the two writes of a join or a
 * leave, the faction answers.
 *
 * @param {string} holderUuid a group's uuid, or a lone actor's
 * @returns {{host: ChartActor, row: UnitRow}|null} the host actor and a plain copy of the row, null where no chart names it
 */
export function orgHostOf(holderUuid) {
  if (!holderUuid || !docOf(holderUuid)) return null;
  index ??= buildIndex();
  /** @type {{hostUuid: string, key: string, host: ChartActor, row: UnitRow, isGroup: boolean}[]} */
  const live = [];
  for (const hit of index.get(holderUuid) ?? []) {
    /** @type {ChartActor | null} */
    const host = docOf(hit.hostUuid);
    const row = host ? unitsOf(host).find((r) => r.key === hit.key && r.holderUuid === holderUuid) : null;
    if (host && row) live.push({ ...hit, host, row, isGroup: isGroupActor(host) });
  }
  const chosen = preferredHost(live);
  return chosen ? { host: chosen.host, row: chosen.row } : null;
}

/**
 * Keep the index honest. Registered once by lib's module.mjs: an actor created or
 * deleted, or updated in its `units`, drops the index. A holder or a host deleted
 * between two drops reads empty through the verification `orgHostOf` does.
 */
export function registerOrgIndex() {
  Hooks.on("createActor", invalidate);
  Hooks.on("deleteActor", invalidate);
  Hooks.on("updateActor", (_actor, changed) => {
    if (changed.system && "units" in changed.system) invalidate();
  });
}

/* -------------------------------------------- */
/*  Leader and morale                            */
/* -------------------------------------------- */

/**
 * A group as the chart knows it: an unlinked token's actor is read as its base actor.
 * @param {ChartActor | null | undefined} group
 * @returns {ChartActor | null | undefined}
 */
const baseOf = (group) => (group?.isToken ? (group.token?.baseActor ?? group) : group);

/**
 * A group's officer part as the world has it now: the cached bonus, and whether the
 * officer it names is up (resolved, above zero hit points, not marked dead). The one
 * read a group's own term and every unit above it share, so the two cannot differ.
 * @param {ChartActor | null | undefined} group an unlinked token's actor is read as its base actor
 * @returns {{bonus: number|null, up: boolean}}
 */
export function officerPartOf(group) {
  const system = baseOf(group)?.system;
  const unit = isRecord(system) ? system["unit"] : null;
  const bonus = isRecord(unit) ? unit["officerMoraleBonus"] : null;
  const officer = isRecord(unit) ? unit["officerUuid"] : null;
  // @ts-expect-error -- ActorLike (hp-logic) does not admit the index entry a uuid can resolve to
  const up = isOfficerUp(typeof officer === "string" ? docOf(officer) : null);
  return { bonus: typeof bonus === "number" ? bonus : null, up };
}

/**
 * What a group's officer adds to morale now: the bonus while the officer is up,
 * nothing while it is down, unresolved or the bonus unread.
 * @param {ChartActor | null | undefined} group an unlinked token's actor is read as its base actor
 * @returns {number}
 */
export function officerMoraleOf(group) {
  return officerPartValue(officerPartOf(group));
}

/**
 * The morale part a group takes from the units above it in whichever chart holds
 * its row: each ancestor row's holder group contributes its officer's morale part
 * while that officer is up (`officerPartOf`). A group no chart names, or one with
 * nothing above it, takes none. A group's own officer is `commandMorale`'s own
 * term, read the same way (`officerMoraleOf`), and is not read here.
 *
 * @param {ChartActor|null} group the group asking; an unlinked token's actor is read as its base actor
 * @returns {number}
 */
export function moraleFromUnitsAbove(group) {
  const owner = baseOf(group);
  const found = owner?.uuid ? orgHostOf(owner.uuid) : null;
  if (!found) return 0;
  return moraleFromAbove(found.row.key, nodesOf(unitsOf(found.host)), (holderUuid) => {
    /** @type {ChartActor | null} */
    const holder = docOf(holderUuid);
    if (!isGroupActor(holder)) return null;
    return officerPartOf(holder);
  });
}
