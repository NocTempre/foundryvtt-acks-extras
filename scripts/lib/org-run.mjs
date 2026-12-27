// @ts-check
/* global Actor, fromUuid */
/**
 * The executor of an organisation write plan (docs/lib/ORGANISATION.md, "The
 * executor"): it carries the ordered ops of `org-write-logic.mjs`'s Roll and Add
 * out over the world through lib's own writers (`group.mjs`, `place.mjs`), with a
 * ref map that turns each `"new:<id>"` the plan names into the uuid of the
 * document made for it.
 *
 * Lib knows no creature, family or unit word, so the two things that need one are
 * the caller's, handed in as callbacks:
 *
 *  - `mint(spec, {key})` finds or makes the world actor of one prototype spec and
 *    answers `{actor, made}`. It is called only when a stack first names the
 *    prototype, so a creature nothing but a leader used is never made twice.
 *  - `makeLeader(op, spec, mount)` makes the one actor of a unit's leader, from the
 *    prototype spec and the figures the op carries, and answers it.
 *
 * Every id made is returned, on a refusal and on a failure too, so a caller can
 * track and sweep what a run left. A plan is carried out in order and a write
 * that fails stops the run; what landed stands.
 */
import { MODULE_ID } from "./constants.mjs";
import { getPath } from "./dotted-path.mjs";
import { GROUP_ACTOR_TYPE, officerUnitFields } from "./group-logic.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { addLabelledStack, addStack, patchStack, setParentGroup, setStackPrototype } from "./group.mjs";
import { addOccupant, removeOccupant } from "./place.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./org-write-logic.mjs").RollOp} RollOp */
/** @typedef {import("./org-write-logic.mjs").MakeActorOp} MakeActorOp */
/** @typedef {import("./org-write-logic.mjs").TreeProto} TreeProto */
/** @typedef {Actor.Stored} ActorDoc */
/** @typedef {{uuid?: string | undefined, label?: string | undefined}} Mount a mount as a stack or a leader records it */
/** @typedef {{ok: boolean, reason?: string, ops: RollOp[]}} Plan an `org-write-logic.mjs` plan */
/** @typedef {{groups: string[], prototypes: string[], leaders: string[]}} Made the ids a run made, by kind */
/** @typedef {{reason: string, error?: string, name?: string}} Stop why a run did not go on */
/** @typedef {{ok: boolean, reason?: string, error?: string, name?: string, done: number, created: string[], made: Made, reused: string[], refs: Record<string, string>}} RunResult */
/** @typedef {(spec: TreeProto, info: {key: string}) => Promise<{actor: ActorDoc, made: boolean} | null>} Mint */
/** @typedef {(op: MakeActorOp, spec: TreeProto, mount: Mount | null) => Promise<ActorDoc | null>} MakeLeader */

/**
 * @typedef {object} Run  What the ops of one plan share.
 * @property {Map<string, string>} refs
 * @property {Map<string, {key: string, spec: TreeProto}>} specs
 * @property {Map<string, ActorDoc>} minted
 * @property {Map<string, ActorDoc | null>} docs
 * @property {Made} made
 * @property {string[]} reused
 * @property {Mint | null} mint
 * @property {MakeLeader | null} makeLeader
 * @property {number} done
 */

/** The ops this executor carries out. */
const OPS = new Set(["prototype", "createGroup", "parent", "addStack", "addLabelledStack", "makeActor", "setOfficer", "setStack", "update", "addOccupant", "removeOccupant"]);

/** @typedef {string & {readonly ref: true}} Ref a plan value that names a document the plan makes */

/**
 * Whether a plan value is a ref to a document the plan makes.
 * @param {unknown} v
 * @returns {v is Ref}
 */
const isRef = (v) => typeof v === "string" && v.startsWith("new:");

/**
 * A refusal before anything was written.
 * @param {string} reason
 * @param {{name?: string}} [extra]
 * @returns {RunResult}
 */
const refused = (reason, extra = {}) => ({ ok: false, reason, done: 0, created: [], made: { groups: [], prototypes: [], leaders: [] }, reused: [], refs: {}, ...extra });

/**
 * The result of a run so far, with what the caller adds.
 * @param {Run} run
 * @param {{ok: boolean, reason?: string, error?: string}} extra
 * @returns {RunResult}
 */
const resultOf = (run, extra) => ({
  done: run.done,
  created: [...run.made.groups, ...run.made.prototypes, ...run.made.leaders],
  made: run.made,
  reused: run.reused,
  refs: Object.fromEntries(run.refs),
  ...extra,
});

/**
 * Whether a resolved document is an actor.
 * @param {unknown} doc
 * @returns {doc is ActorDoc}
 */
const isActorDoc = (doc) => isRecord(doc) && doc["documentName"] === "Actor";

/**
 * The uuid a plan value stands for: a made document's, or the value itself.
 * @param {Run} run
 * @param {string | null | undefined} v
 * @returns {string | null | undefined}
 */
const uuidOf = (run, v) => (isRef(v) ? run.refs.get(v) : v);

/**
 * The actor a uuid names, read once and kept; null where there is none.
 * @param {Run} run
 * @param {string | null | undefined} uuid
 * @returns {Promise<ActorDoc | null>}
 */
async function docOfUuid(run, uuid) {
  if (!uuid) return null;
  if (!run.docs.has(uuid)) {
    const found = await fromUuid(uuid).catch(() => null);
    run.docs.set(uuid, isActorDoc(found) ? found : null);
  }
  return run.docs.get(uuid) ?? null;
}

/**
 * The actor a plan value stands for, a made one or an existing one.
 * @param {Run} run
 * @param {string | null | undefined} v
 * @returns {Promise<ActorDoc | null>}
 */
const docOfRef = (run, v) => docOfUuid(run, uuidOf(run, v));

/**
 * The value with every ref replaced by its uuid; a ref nothing made is a refusal, never a written string.
 * @param {Run} run
 * @param {unknown} value
 * @returns {unknown}
 */
function substitute(run, value) {
  if (isRef(value)) {
    const uuid = run.refs.get(value);
    if (uuid === undefined) throw new Error(`unresolved ${value}`);
    return uuid;
  }
  if (Array.isArray(value)) return value.map((v) => substitute(run, v));
  if (isRecord(value)) return substituteEntries(run, value);
  return value;
}

/**
 * A record with every ref in it replaced by its uuid.
 * @param {Run} run
 * @param {Record<string, unknown>} record
 * @returns {Record<string, unknown>}
 */
const substituteEntries = (run, record) => Object.fromEntries(Object.entries(record).map(([k, v]) => [k, substitute(run, v)]));

/**
 * The world actor a stack copies: a library uuid, or a prototype minted when first named.
 * @param {Run} run
 * @param {string | null | undefined} ref
 * @returns {Promise<ActorDoc | null>}
 */
async function sourceOf(run, ref) {
  if (!isRef(ref)) return docOfUuid(run, ref);
  const known = run.minted.get(ref);
  if (known) return known;
  const held = run.specs.get(ref);
  if (!held || held.spec.kind === "label" || typeof run.mint !== "function") return null;
  const hit = await run.mint(held.spec, { key: held.key });
  if (!hit?.actor) return null;
  run.minted.set(ref, hit.actor);
  run.refs.set(ref, hit.actor.uuid);
  (hit.made ? run.made.prototypes : run.reused).push(hit.actor.uuid);
  return hit.actor;
}

/**
 * A mount as a stack or a leader records it: the creature's uuid and name, or the printed word alone.
 * @param {Run} run
 * @param {string | null | undefined} ref
 * @returns {Promise<Mount | null>}
 */
async function mountOf(run, ref) {
  if (!ref) return null;
  const held = isRef(ref) ? run.specs.get(ref) : null;
  if (held?.spec.kind === "label") return { label: held.spec.label };
  const actor = await sourceOf(run, ref);
  return actor ? { uuid: actor.uuid, label: actor.name } : null;
}

/**
 * The existing document an op writes, if it writes one.
 * @param {RollOp} op
 * @returns {string | null}
 */
function targetOf(op) {
  switch (op.op) {
    case "update":
    case "parent":
      return op.uuid;
    case "addOccupant":
    case "removeOccupant":
      return op.place;
    case "setStack":
    case "setOfficer":
      return op.group;
    default:
      return null;
  }
}

/**
 * Every document a plan writes that already exists must be there, and writable, before the first write.
 * @param {Run} run
 * @param {RollOp[]} ops
 * @returns {Promise<Stop | null>}
 */
async function preflight(run, ops) {
  for (const op of ops) {
    const actor = "actor" in op ? op.actor : null;
    if (actor && !isRef(actor) && !(await docOfUuid(run, actor))) return { reason: "missing" };
    const target = targetOf(op);
    if (!target || isRef(target)) continue;
    const doc = await docOfUuid(run, target);
    if (!doc) return { reason: "missing" };
    if (!doc.isOwner) return { reason: "notOwner", name: doc.name };
  }
  return null;
}

/**
 * The stop for a document an op needed and the world did not hold.
 * @param {string} what
 * @returns {Stop}
 */
const lacking = (what) => ({ reason: "failed", error: `no document for ${what}` });

/**
 * Whether a type is one an actor takes: a core type, or a module's `<module>.<type>`.
 * @param {string} type
 * @returns {type is Actor.SubType}
 */
const isActorType = (type) => ["base", ACTOR_TYPE.character, ACTOR_TYPE.monster].includes(type) || /^[^.]+\.[^.]+$/u.test(type);

/**
 * Make the group a plan names.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "createGroup"}>} op
 * @returns {Promise<Stop | null>}
 */
async function createGroup(run, op) {
  const type = GROUP_ACTOR_TYPE;
  if (!isActorType(type)) return { reason: "failed", error: `no group type ${type}` };
  const group = await Actor.implementation.create({ name: op.name, type });
  if (!group) return { reason: "failed", error: `no group made for ${op.ref}` };
  run.refs.set(op.ref, group.uuid);
  run.docs.set(group.uuid, group);
  run.made.groups.push(group.uuid);
  return null;
}

/**
 * Nest a group inside another.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "parent"}>} op
 * @returns {Promise<Stop | null>}
 */
async function parentGroup(run, op) {
  const group = await docOfRef(run, op.uuid);
  if (!group) return lacking(op.uuid);
  const outcome = await setParentGroup(group, uuidOf(run, op.parentUuid) ?? null);
  return !outcome.ok && outcome.reason !== "same" ? { reason: outcome.reason ?? "failed" } : null;
}

/**
 * Add a stack of a creature to a group.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "addStack"}>} op
 * @returns {Promise<Stop | null>}
 */
async function addPrototypeStack(run, op) {
  const group = await docOfRef(run, op.group);
  const source = await sourceOf(run, op.prototype);
  if (!group || !source) return { reason: "noPrototype", error: String(op.prototype) };
  const gen = { ...op.gen };
  if (op.mount) gen["mount"] = { ...(await mountOf(run, op.mount.prototype)), perBody: op.mount.perBody };
  if (op.carry) gen["carry"] = { ...op.carry };
  if (op.speakers != null) gen["speakers"] = op.speakers;
  const key = await addStack(group, source, { count: op.count, gen, lair: op.lair ?? null, ...(op.fixedHp === undefined ? {} : { fixedHp: op.fixedHp }) });
  return key ? null : { reason: "failed", error: "addStack" };
}

/**
 * Add a stack of a creature no entry answered, by its printed word.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "addLabelledStack"}>} op
 * @returns {Promise<Stop | null>}
 */
async function addPrintedStack(run, op) {
  const group = await docOfRef(run, op.group);
  if (!group) return lacking(op.group);
  const key = await addLabelledStack(group, { label: op.label, count: op.count, gen: op.gen, lair: op.lair ?? null, ...(op.fixedHp === undefined ? {} : { fixedHp: op.fixedHp }) });
  return key ? null : { reason: "failed", error: "addLabelledStack" };
}

/**
 * Make the actor of a unit's leader through the caller's `makeLeader`.
 * @param {Run} run
 * @param {MakeActorOp} op
 * @returns {Promise<Stop | null>}
 */
async function makeLeaderActor(run, op) {
  /** @type {{spec: TreeProto} | undefined} */
  const held = isRef(op.spec) ? run.specs.get(op.spec) : { spec: { kind: "entry", ...(op.spec === null ? {} : { uuid: op.spec }) } };
  if (!held || typeof run.makeLeader !== "function") return { reason: "noPrototype", error: String(op.spec) };
  const actor = await run.makeLeader(op, held.spec, await mountOf(run, op.mount?.prototype));
  if (!actor) return { reason: "failed", error: `no leader made for ${op.ref}` };
  run.refs.set(op.ref, actor.uuid);
  run.docs.set(actor.uuid, actor);
  run.made.leaders.push(actor.uuid);
  return null;
}

/**
 * Make a leader a group's officer. The figures go through the one writer a hire uses; a level the op does not carry leaves the group's as it is.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "setOfficer"}>} op
 * @returns {Promise<Stop | null>}
 */
async function setOfficer(run, op) {
  const group = await docOfRef(run, op.group);
  if (!group) return lacking(op.group);
  const fields = officerUnitFields({ moraleBonus: op.moraleBonus, ...(op.level === undefined ? {} : { level: op.level }) });
  const figures = Number.isInteger(op.level) ? fields : { "system.unit.officerMoraleBonus": fields["system.unit.officerMoraleBonus"] };
  /** @type {Record<string, unknown>} */
  const changes = { "system.unit.officerUuid": uuidOf(run, op.officer), ...figures };
  await group.update(changes);
  return null;
}

/** @typedef {{roster?: unknown[], size: {current: number, initial: number}, gen?: Record<string, unknown>}} StackRow one stored stack, as the count change reads it */

/**
 * Set a stack's count, and record a thrown count as the stack's rolled one again.
 * @param {StackRow} s
 * @param {Extract<RollOp, {op: "setStack"}>} op
 */
function recount(s, op) {
  const asked = Math.max(Math.floor(Number(op.count)) || 0, 0);
  const n = Math.max(asked, (s.roster ?? []).length);
  s.size.current = n;
  s.size.initial = n;
  // A thrown count is the stack's rolled one again: the record `byHandOf` compares the count with. A roster that floors the count
  // leaves a total the dice did not give, so no dice are recorded beside it.
  if (Array.isArray(op.thrown)) s.gen = { ...s.gen, rolled: n, thrown: n === asked ? [...op.thrown] : [] };
}

/**
 * Re-point a stack at another prototype, or change its count.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "setStack"}>} op
 * @returns {Promise<Stop | null>}
 */
async function setStack(run, op) {
  const group = await docOfRef(run, op.group);
  if (!group) return { reason: "missing" };
  if (op.prototype !== undefined) {
    const source = await sourceOf(run, op.prototype);
    if (!source || !(await setStackPrototype(group, op.stack, source))) return { reason: "noPrototype", error: op.prototype };
  }
  if (op.count !== undefined) {
    const hit = await patchStack(group, op.stack, (/** @type {StackRow} */ s) => {
      recount(s, op);
    });
    if (!hit) return { reason: "noStack", error: op.stack };
  }
  return null;
}

/**
 * Write an update to a document the plan names, with its refs made uuids.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "update"}>} op
 * @returns {Promise<Stop | null>}
 */
async function updateDoc(run, op) {
  const target = await docOfRef(run, op.uuid);
  if (!target) return { reason: "missing" };
  await target.update(substituteEntries(run, op.update));
  return null;
}

/**
 * Put an actor on a place's roster, and check it is there.
 * @param {Run} run
 * @param {Extract<RollOp, {op: "addOccupant"}>} op
 * @returns {Promise<Stop | null>}
 */
async function addPlaceOccupant(run, op) {
  const place = await docOfUuid(run, op.place);
  const actor = await docOfRef(run, op.actor);
  if (!place || !actor) return { reason: "failed", error: "addOccupant" };
  await addOccupant(place, actor);
  const roster = getPath(place, "system.roster");
  return Array.isArray(roster) && roster.some((r) => getPath(r, "uuid") === actor.uuid) ? null : { reason: "failed", error: "addOccupant" };
}

/**
 * Carry one op out. Null is success; a stop ends the run.
 * @param {Run} run
 * @param {RollOp} op
 * @returns {Promise<Stop | null>}
 */
async function carryOutOp(run, op) {
  switch (op.op) {
    case "prototype":
      run.specs.set(op.ref, { key: op.key, spec: op.spec });
      return null;
    case "createGroup":
      return createGroup(run, op);
    case "parent":
      return parentGroup(run, op);
    case "addStack":
      return addPrototypeStack(run, op);
    case "addLabelledStack":
      return addPrintedStack(run, op);
    case "makeActor":
      return makeLeaderActor(run, op);
    case "setOfficer":
      return setOfficer(run, op);
    case "setStack":
      return setStack(run, op);
    case "update":
      return updateDoc(run, op);
    case "addOccupant":
      return addPlaceOccupant(run, op);
    case "removeOccupant":
      await removeOccupant(await docOfUuid(run, op.place), uuidOf(run, op.actor));
      return null;
    default:
      return null;
  }
}

/**
 * Carry a plan out.
 *
 * @param {Plan | null | undefined} plan an `org-write-logic.mjs` plan
 * @param {{mint?: Mint | null, makeLeader?: MakeLeader | null}} [provider]
 * @returns {Promise<RunResult>}
 */
export async function runPlan(plan, { mint = null, makeLeader = null } = {}) {
  if (!plan?.ok) return refused(plan?.reason ?? "noPlan");
  if (plan.ops.some((op) => !OPS.has(op.op))) return refused("badOp");

  /** @type {Run} */
  const run = { refs: new Map(), specs: new Map(), minted: new Map(), docs: new Map(), made: { groups: [], prototypes: [], leaders: [] }, reused: [], mint, makeLeader, done: 0 };
  const unwritable = await preflight(run, plan.ops);
  if (unwritable) return refused(unwritable.reason, unwritable);

  try {
    for (const op of plan.ops) {
      const stop = await carryOutOp(run, op);
      if (stop) return resultOf(run, { ok: false, ...stop });
      run.done++;
    }
  } catch (error) {
    console.warn(`${MODULE_ID} | an organisation plan failed`, error);
    const message = isRecord(error) ? error["message"] : undefined;
    return resultOf(run, { ok: false, reason: "failed", error: String(message ?? error) });
  }
  return resultOf(run, { ok: true });
}
