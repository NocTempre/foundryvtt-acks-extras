/* global game, foundry, ui, Actor, Roll, Hooks, CONFIG, CONST, fromUuid, fromUuidSync */
/**
 * Group operations — the lifecycle of a stacked actor (see data/group-data.mjs).
 * A group holds a LIST of stacks, each with a SPARSE roster (a record per body
 * that has diverged; nothing for pristine bodies). See docs/lib/GROUPS.md,
 * "The lifecycle" for the deploy/recall compatibility strategy and its table
 * of operations, "The roster follows the canvas, not the other way round" and
 * "Group writes are batched, not per-body" for two invariants kept throughout.
 *
 * These operations write world documents (tokens, actors) and so run on the
 * calling client under Foundry's own permission checks; they do not route
 * over a socket — a consumer needing GM-routed writes wraps them.
 */
import { FLAG_FOOTPRINT_LOCK, FLAG_SIZE_STAMP, GROUP_LANG_PREFIX, KEEP_HIT_POINTS_OPTION, MODULE_ID } from "./constants.mjs";
import GroupData, { GROUP_CATEGORY, GROUP_STATE } from "./data/group-data.mjs";
import {
  GROUP_ACTOR_TYPE,
  GROUP_FLAG,
  MEMBER_FLAG,
  STACK_FLAG,
  bodyCount,
  byOrdinal,
  cleanDelta,
  deployedBodies,
  deployedTree,
  groupAncestors,
  groupDescendants,
  groupNodes,
  groupTree,
  isDerivedEffect,
  isGeneratedStack,
  isGroupActor,
  keptTokenSize,
  liveRows,
  memberName,
  moveRefusal,
  nextOrdinal,
  noTokenSize,
  receiveStack,
  sizeFromEcology,
  splitPlan,
  wouldCycleGroup,
} from "./group-logic.mjs";
import { IN_LAIR_FLAG, settleStack, stackLair } from "./in-lair.mjs";
import { placeBodies } from "./body-placement.mjs";
import { bodyDown } from "./hp-logic.mjs";
import { mountedBodies, standMounts, storableDelta, unpairMounts } from "./group-mount.mjs";
import { mountOutcome, riderKey } from "./group-mount-logic.mjs";
import { ORG_PROTOTYPE_FLAG } from "./org-write-logic.mjs";
import { registerGroupCombat, whisperJudges } from "./group-combat.mjs";
import { isPrimaryGM, makeLoc, replacementToken } from "./util.mjs";
import { serialLane } from "./lanes.mjs";
import { notifyGuidance } from "./notify.mjs";
import { settled } from "./token-centre.mjs";
import { STOCK_HIT_DICE } from "./stock-dice.mjs";

// Re-export the Foundry-free lifecycle logic so consumers reach it all through
// `acksLib.groups`, while the pure half stays independently Node-importable.
export {
  GROUP_ACTOR_TYPE,
  GROUP_CATEGORY,
  GROUP_FLAG,
  MEMBER_FLAG,
  STACK_FLAG,
  bodyCount,
  cleanDelta,
  deployedBodies,
  deployedTree,
  groupAncestors,
  groupDescendants,
  groupNodes,
  groupTree,
  isDerivedEffect,
  isGeneratedStack,
  isGroupActor,
  liveRows,
  memberName,
  moveRefusal,
  nextOrdinal,
  sizeFromEcology,
  wouldCycleGroup,
};

const loc = makeLoc(GROUP_LANG_PREFIX);

/** A stack's name in a warning: its label, or the empty-row word. */
const stackLabel = (stack) => stack?.template?.label || game.i18n.localize(`${GROUP_LANG_PREFIX}.emptyStack`);

/** Hooks other modules key off. Namespaced per the family convention. */
export const GROUP_HOOKS = Object.freeze({
  DEPLOYED: "acksLibGroupDeployed",
  RECALLED: "acksLibGroupRecalled",
  CASUALTY: "acksLibGroupCasualty",
  DETACHED: "acksLibGroupDetached",
});

/** Is this actor one of our stacks? Read the registered type, not a guess. */
export const isGroup = (actor) => actor?.system instanceof GroupData || isGroupActor(actor);

/* -------------------------------------------- */
/*  Stack storage helpers                        */
/* -------------------------------------------- */

/**
 * Read-modify-write ONE stack by key, re-reading fresh so concurrent writes to
 * different stacks (or members) do not clobber each other. `mutate` edits the
 * stack object in place; a missing key is a no-op that returns false.
 */
export async function patchStack(group, stackKey, mutate) {
  const stacks = group.system.toObject().stacks;
  const stack = stacks.find((s) => s.key === stackKey);
  if (!stack) return false;
  mutate(stack);
  await group.update({ "system.stacks": stacks });
  return true;
}

/**
 * Read-modify-write ONE roster member of ONE stack, re-reading fresh so
 * concurrent deploys of different members do not clobber each other's writes.
 * `mutate` edits the member in place; a missing stack or key is a no-op.
 */
export async function patchMember(group, stackKey, memberKey, mutate) {
  const stacks = group.system.toObject().stacks;
  const stack = stacks.find((s) => s.key === stackKey);
  const member = stack?.roster.find((m) => m.key === memberKey);
  if (!member) return false;
  mutate(member);
  await group.update({ "system.stacks": stacks });
  return true;
}

/* -------------------------------------------- */
/*  Member tokens                                */
/* -------------------------------------------- */

/** The note a body carries once it has fallen. */
function fellNote() {
  return game?.i18n?.localize?.("ACKS-LIB.group.fellInBattle") || "fell in battle";
}

/**
 * The token a deployed member is standing on, or null when it is gone.
 * Resolved SYNCHRONOUSLY — world documents always are — so the token can be
 * collected before a write clears the link that names it.
 */
function memberToken(member) {
  const uuid = member?.tokenUuid;
  if (!uuid) return null;
  const doc = typeof fromUuidSync === "function" ? fromUuidSync(uuid) : null;
  return doc?.documentName === "Token" ? doc : null;
}

/**
 * Did this body come off the field down (`bodyDown`: at or below zero hit
 * points, or marked defeated)? Read so it survives the token's destruction: the
 * synthetic actor is torn down with the token, but the delta the member's own
 * HP was rolled into is still on the document.
 */
const fell = (tokenDoc) => bodyDown(tokenDoc) !== null;

/**
 * The prototype token a deployed body was built from: its base actor's, or the
 * stack's base actor's where the token cannot name one. Null where neither can.
 */
function prototypeOf(token, group, stackKey) {
  const own = token?.baseActor?.prototypeToken;
  if (own) return own;
  const uuid = group.system?.stackOf?.(stackKey)?.template?.uuid;
  const base = uuid && typeof fromUuidSync === "function" ? fromUuidSync(uuid) : null;
  return base?.prototypeToken ?? null;
}

/**
 * What a deployed body's token tells its record when it comes off the board:
 * the delta it carried (without the link to a mount's token, which is gone with
 * it), whether it fell, and the size a hand gave it. Recall and a body deleted
 * by hand fold through this one reading.
 */
function foldOf(token, group, stackKey, memberKey) {
  const locked = Boolean(token.getFlag?.(MODULE_ID, FLAG_FOOTPRINT_LOCK));
  const stamp = token.getFlag?.(MODULE_ID, FLAG_SIZE_STAMP) ?? null;
  return {
    stackKey,
    memberKey,
    delta: storableDelta(token.delta?.toObject?.() ?? {}),
    tokenSize: keptTokenSize(token._source, prototypeOf(token, group, stackKey), { locked, stamp }),
    fell: fell(token),
  };
}

/**
 * What coming off the board does with a rider's mount: its fold goes on the
 * rider's (`mount`), and its token is either taken off with the rider
 * (`remove`) or left standing and unpaired (`unpair`). See `mountOutcome`.
 *
 * @param {TokenDocument[]|undefined} tokens the mount tokens naming the rider's record
 * @param {object} fold the rider's fold; `fold.mount` is set where one is stored
 * @returns {{remove: TokenDocument[], unpair: TokenDocument[]}}
 */
function gatherMount(tokens, fold) {
  const out = { remove: [], unpair: [] };
  const [mount, ...stale] = tokens ?? [];
  out.unpair.push(...stale);
  if (!mount) return out;
  const outcome = mountOutcome({ riderFell: fold.fell, mountFell: fell(mount), delta: storableDelta(mount.delta?.toObject?.() ?? {}) });
  if (outcome.store) fold.mount = outcome.store;
  (outcome.remove ? out.remove : out.unpair).push(mount);
  return out;
}

/** Delete tokens across however many scenes they are on, one call per scene. */
async function removeTokens(tokens) {
  const perScene = new Map();
  for (const token of tokens) {
    if (!token?.parent) continue;
    if (!perScene.has(token.parent)) perScene.set(token.parent, []);
    perScene.get(token.parent).push(token.id);
  }
  for (const [scene, ids] of perScene) {
    try {
      await scene.deleteEmbeddedDocuments("Token", ids);
    } catch (error) {
      console.warn(`${MODULE_ID} | could not remove ${ids.length} member token(s)`, error);
    }
  }
}

/**
 * Fold a batch of deployed members back into their stacks in ONE write: store
 * what happened to each body while it was out, drop the ones that came back at
 * hit points or marked defeated to casualties, and shrink each stack by the number that fell. Callers
 * stash through here before deleting the tokens the folds were read from.
 *
 * @param {{stackKey: string, memberKey: string, delta: object, tokenSize: object, fell: boolean, mount?: {delta: object, dead: boolean}}[]} folds
 *   a fold's `mount` is what its rider's mount token came back as, stored on the rider's record
 * @returns {Promise<number>} how many of them fell
 */
async function foldMembers(group, folds) {
  if (!folds.length) return 0;
  let casualties = 0;
  const stacks = group.system.toObject().stacks;
  for (const fold of folds) {
    const stack = stacks.find((s) => s.key === fold.stackKey);
    const member = stack?.roster.find((m) => m.key === fold.memberKey);
    // A body already dead or promoted out left the headcount when that
    // happened; folding it a second time would take it off twice.
    if (!member || member.state === GROUP_STATE.dead || member.state === GROUP_STATE.detached) continue;
    member.delta = fold.delta;
    if (fold.mount) member.mount = fold.mount;
    member.tokenSize = fold.tokenSize ?? noTokenSize();
    member.tokenUuid = "";
    if (fold.fell) {
      member.state = GROUP_STATE.dead;
      member.note = member.note || fellNote();
      stack.size.current = Math.max(0, (stack.size.current ?? 0) - 1);
      casualties++;
    } else {
      member.state = GROUP_STATE.materialized;
    }
  }
  await group.update({ "system.stacks": stacks });
  return casualties;
}

/**
 * A `deployed` record whose token no longer exists is a body still standing,
 * not a body spent: flip it back to `materialized` in place so it is chosen
 * again, rather than shrinking the headcount. See docs/lib/DECISIONS.md, "The
 * roster follows the canvas, not the other way round".
 *
 * @param {object} stack a plain source
 * @returns {number} how many records were freed
 */
function freeStranded(stack) {
  let freed = 0;
  for (const member of stack.roster ?? []) {
    if (member.state !== GROUP_STATE.deployed) continue;
    if (memberToken(member)) continue;
    member.state = GROUP_STATE.materialized;
    member.tokenUuid = "";
    freed++;
  }
  return freed;
}

/**
 * Free every stranded record of a group (`freeStranded`) in one write.
 *
 * @returns {Promise<number>} how many records were freed
 */
export async function reconcileStrandedMembers(group) {
  if (!isGroup(group)) return 0;
  const stacks = group.system.toObject().stacks;
  const freed = stacks.reduce((n, stack) => n + freeStranded(stack), 0);
  if (freed) await group.update({ "system.stacks": stacks });
  return freed;
}

/**
 * The token a deletion hands a deployed body on to (`replacementToken`: core
 * moving it to another scene), or null. Only a token still carrying this
 * body's group and member flags is the same body.
 */
function successorBody(tokenDoc, options) {
  const next = replacementToken(tokenDoc, options);
  const same = (key) => next?.getFlag?.(MODULE_ID, key) === tokenDoc.getFlag(MODULE_ID, key);
  return same(GROUP_FLAG) && same(MEMBER_FLAG) ? next : null;
}

/**
 * A member's token was removed from a scene by something other than a recall
 * (the Judge clearing the fallen off the board, core moving the body to another
 * scene). Reconcile the roster with what the canvas now says: a body with a
 * successor is standing there, so its record names the successor; any other is
 * folded back in, and the stack's headcount drops if it left at ≤0 hp. Keyed
 * on the record still naming THIS token, whose uuid carries its scene, and
 * which every deliberate route (recall, casualties, detach) clears first.
 */
async function reconcileDeletedToken(tokenDoc, next) {
  const groupUuid = tokenDoc.getFlag(MODULE_ID, GROUP_FLAG);
  const group = groupUuid ? await fromUuid(groupUuid) : null;
  if (!isGroup(group)) return;
  const stackKey = tokenDoc.getFlag(MODULE_ID, STACK_FLAG) ?? group.system.primaryStack?.key;
  const memberKey = tokenDoc.getFlag(MODULE_ID, MEMBER_FLAG);
  const member = group.system.stackOf(stackKey)?.roster.find((m) => m.key === memberKey);
  if (member?.state !== GROUP_STATE.deployed || member.tokenUuid !== tokenDoc.uuid) return;
  if (next) {
    await patchMember(group, stackKey, memberKey, (m) => (m.tokenUuid = next.uuid));
    return;
  }
  const fold = foldOf(tokenDoc, group, stackKey, memberKey);
  const mount = gatherMount(mountedBodies(game.scenes).get(riderKey(group.uuid, stackKey, memberKey)), fold);
  const dead = await foldMembers(group, [fold]);
  await removeTokens(mount.remove);
  await unpairMounts(mount.unpair);
  if (dead) Hooks.callAll(GROUP_HOOKS.CASUALTY, group, dead, stackKey);
}

/** This client's reconciliations, which run one at a time. */
const reconcileLane = serialLane();

/**
 * Keep every stack's roster true to the canvas. One client does the write, so
 * the primary GM alone reconciles; other clients see the result through the
 * actor update. Also installs the group token's combat hooks (group-combat.mjs),
 * which deploy and recall through the operations below.
 */
export function registerGroupCleanup() {
  registerGroupCombat({ deploy, recall });
  Hooks.on("deleteToken", (tokenDoc, options) => {
    if (!isPrimaryGM() || !tokenDoc?.getFlag?.(MODULE_ID, GROUP_FLAG)) return;
    // Resolved now, not when the reconciliation's turn comes: a body sent
    // straight back has deleted its successor by then.
    const next = successorBody(tokenDoc, options);
    // In order, each reading what the one before it wrote: a round trip
    // deletes twice before the first write lands, and the second deletion's
    // guard is the token the first one recorded.
    reconcileLane(() => reconcileDeletedToken(tokenDoc, next)).catch((error) => console.error(`${MODULE_ID} | group roster reconciliation failed`, error));
  });
}

/* -------------------------------------------- */
/*  Prototype / stacks                           */
/* -------------------------------------------- */

/**
 * The one-body stat block the GROUP token shows: mirror the source onto the
 *  representative fields. Called when the group's FIRST stack changes.
 */
function representativeMirror(source) {
  const sys = source.system ?? {};
  const mirror = {};
  if (sys.hp) mirror["system.hp"] = { hd: sys.hp.hd, value: sys.hp.value, max: sys.hp.max, bhr: sys.hp.bhr };
  if (sys.ac) mirror["system.ac"] = { value: sys.ac.value ?? 0, mod: sys.ac.mod ?? 0 };
  if (sys.saves) mirror["system.saves"] = foundry.utils.deepClone(sys.saves);
  if (sys.attack?.throw != null) mirror["system.attack.throw"] = sys.attack.throw;
  if (sys.movement?.base != null) mirror["system.movement.base"] = sys.movement.base;
  if (sys.details?.alignment) mirror["system.details.alignment"] = sys.details.alignment;
  if (sys.details?.morale != null) mirror["system.details.morale"] = sys.details.morale;
  return mirror;
}

/**
 * The write that takes a stack off its group. Losing the first stack reseeds the
 *  representative block from the one that takes its place; an emptied group keeps it.
 */
function stackTaken(stacks, stackKey) {
  const rest = stacks.filter((s) => s.key !== stackKey);
  const update = { "system.stacks": rest };
  if (rest.length && stacks[0].key === stackKey) Object.assign(update, representativeMirror(rest[0].template?.snapshot ?? {}));
  return update;
}

/**
 * What the generator stamps on a stack it makes, as a plain source: the recipe
 * part's key and its page, and the figures it wrote for the bodies (the mount
 * they ride, how many carry each piece, how many speak the common tongue). Blank
 * without a part. A figure the generator did not write is left off, and the schema
 * reads it blank.
 */
const genOf = (gen) => {
  const out = { part: String(gen?.part ?? ""), cite: String(gen?.cite ?? "") };
  if (gen?.mount && typeof gen.mount === "object" && Object.keys(gen.mount).length) out.mount = { ...gen.mount };
  if (gen?.carry && typeof gen.carry === "object" && Object.keys(gen.carry).length) out.carry = { ...gen.carry };
  const speakers = gen?.speakers === null || gen?.speakers === undefined || gen?.speakers === "" ? NaN : Number(gen.speakers);
  if (Number.isFinite(speakers)) out.speakers = Math.max(0, Math.floor(speakers));
  const rolled = gen?.rolled === null || gen?.rolled === undefined || gen?.rolled === "" ? NaN : Number(gen.rolled);
  if (Number.isFinite(rolled)) out.rolled = Math.max(0, Math.floor(rolled));
  if (typeof gen?.formula === "string" && gen.formula.trim()) out.formula = gen.formula.trim();
  if (Array.isArray(gen?.thrown)) out.thrown = gen.thrown.filter((d) => Number.isInteger(d));
  return out;
};

/** A printed hit-point figure as a stack stores it: a whole number above zero, else null. */
const fixedHpOf = (n) => (Number.isFinite(Number(n)) && Number(n) >= 1 ? Math.floor(Number(n)) : null);

/** A stack source object seeded from an actor: snapshot + label + type + size. */
function stackFromSource(source, { count = 0, key, gen = null, fixedHp = null, lair = null } = {}) {
  return {
    key: key ?? foundry.utils.randomID(),
    template: {
      uuid: source.uuid ?? null,
      type: source.type ?? "monster",
      label: source.name ?? "",
      snapshot: source.toObject(),
      snapshotTime: Math.floor(game?.time?.worldTime ?? 0),
    },
    size: { current: Math.max(0, count | 0), initial: Math.max(0, count | 0), formula: sizeFromEcology(source) ?? "" },
    gen: genOf(gen),
    fixedHp: fixedHpOf(fixedHp),
    lair,
    roster: [],
  };
}

/**
 * Add a new stack to the group from a source actor (a monster, character, or
 * acks-extras.animal). This is how a mixed unit is built: one `addStack` per
 * troop type — swordsmen, then spearmen. If it becomes the FIRST stack, the
 * group's representative-individual block (the token's bar) is seeded from it.
 *
 * @param {Actor.Stored} group
 * @param {Actor.Stored} source
 * @param {object} [opts]
 * @param {number} [opts.count] living bodies to start with
 * @param {{part?: string, cite?: string, mount?: object, carry?: object, speakers?: number, rolled?: number, formula?: string, thrown?: number[]}} [opts.gen] the recipe part and its page, and the figures the generator wrote for its bodies: the count it rolled, the expression that count was thrown from and the dice of a later throw
 * @param {number} [opts.fixedHp] the printed hit points every body of this stack takes in place of a roll
 * @param {boolean | null} [opts.lair] whether these bodies are in their lair; null is as the map says
 * @returns {Promise<string|null>} the new stack's key, or null
 */
export async function addStack(group, source, { count = 0, gen = null, fixedHp = null, lair = null } = {}) {
  if (!isGroup(group) || !source) return null;
  const stacks = group.system.toObject().stacks;
  const stack = stackFromSource(source, { count, gen, fixedHp, lair });
  stacks.push(stack);
  const update = { "system.stacks": stacks };
  if (stacks.length === 1) Object.assign(update, representativeMirror(source));
  await group.update(update);
  return stack.key;
}

/**
 * Split `count` bodies off a stack into a new stack of the same group, written with
 * the source's reduced count in one update, so no body is ever in both or in neither.
 * Bodies with no record go first, then materialized records in ordinal order, each
 * record moving whole with its delta and so its hit points and wounds (`splitPlan`);
 * a deployed body and a fallen one stay. The new stack copies the source (template,
 * gen, kit, service, morale, mount flag) with a fresh key, the moved records
 * renumbered from 1 and its count and initial count set to `count`; `shape(made, from)`
 * then edits the copy and the reduced source in place before the one write. A source left with no body and no
 * record is dropped from the group.
 *
 * @param {Actor} group
 * @param {string} stackKey the source stack
 * @param {number} count how many bodies to move
 * @param {(made: object, from: object) => void} [shape] edits the new stack's data and the source's before the write
 * @returns {Promise<string|null>} the new stack's key, or null where the stack is gone or fewer than `count` of its bodies can move
 */
export async function splitStack(group, stackKey, count, shape = null) {
  if (!isGroup(group)) return null;
  const stacks = group.system.toObject().stacks;
  const from = stacks.find((s) => s.key === stackKey);
  const plan = from ? splitPlan(from, count) : null;
  if (!plan) return null;
  const made = foundry.utils.deepClone(from);
  made.key = foundry.utils.randomID();
  made.size = { ...from.size, current: count, initial: count, formula: "" };
  made.roster = from.roster
    .filter((m) => plan.records.includes(m.key))
    .map((m, i) => ({ ...foundry.utils.deepClone(m), ordinal: i + 1 }));
  from.roster = from.roster.filter((m) => !plan.records.includes(m.key));
  from.size = { ...from.size, current: from.size.current - count, initial: Math.max(from.size.current - count, from.size.initial - count) };
  if (typeof shape === "function") shape(made, from);
  const at = stacks.indexOf(from);
  stacks.splice(at + 1, 0, made);
  if (from.size.current === 0 && !from.roster.length) stacks.splice(at, 1);
  await group.update({ "system.stacks": stacks });
  return made.key;
}

/**
 * A stack with no creature behind it: a label (the word an import read for a
 * creature no library entry matched) and a count. It has no prototype, so nothing
 * of it can be placed on a map until a creature is dropped on its row
 * (`setStackPrototype`), and every send to the map says so in a whisper to the
 * Judges. It never seeds the representative block.
 *
 * @param {Actor.Stored} group
 * @param {object} stack
 * @param {string} stack.label the word, as the import read it
 * @param {number} [stack.count] living bodies
 * @param {{part?: string, cite?: string}} [stack.gen] the recipe part and its page
 * @param {number} [stack.fixedHp] the printed hit points every body of this stack takes in place of a roll, once a creature is given to it
 * @param {boolean | null} [stack.lair] whether these bodies are in their lair; null is as the map says
 * @returns {Promise<string|null>} the new stack's key, or null
 */
export async function addLabelledStack(group, { label, count = 0, gen = null, fixedHp = null, lair = null } = {}) {
  if (!isGroup(group) || !String(label ?? "").trim()) return null;
  const n = Math.max(0, count | 0);
  const stacks = group.system.toObject().stacks;
  const key = foundry.utils.randomID();
  stacks.push({
    key,
    template: { uuid: null, type: "", label: String(label).trim(), snapshot: {}, snapshotTime: 0 },
    size: { current: n, initial: n, formula: "" },
    gen: genOf(gen),
    fixedHp: fixedHpOf(fixedHp),
    lair,
    roster: [],
  });
  await group.update({ "system.stacks": stacks });
  return key;
}

/**
 * Put a group inside another one (or at the root, with a blank parent). The one
 * writer of `unit.parentGroupUuid`: a loop is refused, since the walk over it
 * could not end, and so is a seat that cannot write the group.
 *
 * @param {Actor.Stored} group
 * @param {string|null} parentUuid the group it stands inside
 * @returns {Promise<{ok: boolean, reason?: "notGroup"|"notOwner"|"missing"|"cycle"|"same"}>}
 */
export async function setParentGroup(group, parentUuid) {
  if (!isGroup(group)) return { ok: false, reason: "notGroup" };
  const next = parentUuid || "";
  if (next && !isGroupActor(await fromUuid(next))) return { ok: false, reason: "missing" };
  if (!group.isOwner) return { ok: false, reason: "notOwner" };
  if ((group.system.unit?.parentGroupUuid ?? "") === next) return { ok: false, reason: "same" };
  if (next && wouldCycleGroup(group.uuid, next)) return { ok: false, reason: "cycle" };
  await group.update({ "system.unit.parentGroupUuid": next });
  return { ok: true };
}

/**
 * Re-point an existing stack at a new prototype (snapshot ⊕ label ⊕ type),
 * preserving its headcount and roster. Reseeds the representative block if this
 * is the first stack.
 */
export async function setStackPrototype(group, stackKey, source) {
  if (!isGroup(group) || !source) return false;
  const stacks = group.system.toObject().stacks;
  const extra = applyStackPrototype(stacks, stackKey, source);
  if (!extra) return false;
  await group.update({ "system.stacks": stacks, ...extra });
  return true;
}

/**
 * Re-point one stack of a draft `stacks` array (a group's `toObject().stacks`,
 * edited in place) at `source`, as `setStackPrototype` does, without writing, so a
 * caller can fold several stacks' changes into one group update.
 * @returns {object|null} the other fields the write carries (the representative
 *   mirror, when the stack is the first), or null where the key is not in `stacks`
 */
export function applyStackPrototype(stacks, stackKey, source) {
  const idx = stacks.findIndex((s) => s.key === stackKey);
  if (idx === -1 || !source) return null;
  stacks[idx].template = {
    uuid: source.uuid ?? null,
    type: source.type ?? "monster",
    label: source.name ?? "",
    snapshot: source.toObject(),
    snapshotTime: Math.floor(game?.time?.worldTime ?? 0),
  };
  if (!stacks[idx].size.formula) stacks[idx].size.formula = sizeFromEcology(source) ?? "";
  return idx === 0 ? representativeMirror(source) : {};
}

/** Remove a stack entirely (its bodies and records go with it). */
export async function removeStack(group, stackKey) {
  if (!isGroup(group)) return false;
  await group.update(stackTaken(group.system.toObject().stacks, stackKey));
  return true;
}

/**
 * Move a stack to another group, the row and everything beneath it: its pristine
 * bodies, its resting records with their hit points, its fallen and its detached.
 * It joins the stack there over the same base (`receiveStack`), else stands as a
 * new one, and it leaves its own group. A record stranded off a deleted token
 * crosses at rest. A group gaining its first stack seeds its representative block
 * from it, and a group losing its first reseeds from the stack that takes its place.
 *
 * Two actors take two writes and no transaction, so the target goes first: bodies
 * caught between the writes stand twice rather than nowhere. A source that then
 * refuses the write takes the target back to what it held.
 *
 * @param {Actor} from the group it leaves
 * @param {Actor} to the group it joins
 * @param {string} stackKey the stack on `from`
 * @param {{merge?: boolean}} [options] `merge: false` stands it as a row of its own (`receiveStack`)
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, n?: number, into?: string, merged?: boolean}>}
 *   `into` is the stack's key on `to`; `reason`, `name` and `n` are `moveRefusal`'s,
 *   or `failed` where a write did
 */
export async function moveStack(from, to, stackKey, { merge = true } = {}) {
  const leaving = isGroup(from) ? from.system.toObject().stacks : [];
  const stack = leaving.find((s) => s.key === stackKey) ?? null;
  if (stack) freeStranded(stack);
  const refusal = moveRefusal(from, to, stack);
  if (refusal) return { ok: false, ...refusal };

  const held = to.system.toObject().stacks;
  const stacks = structuredClone(held);
  const { stack: landed, merged } = receiveStack(stacks, stack, foundry.utils.randomID(), { merge });
  const gained = { "system.stacks": stacks };
  if (!held.length) Object.assign(gained, representativeMirror(stack.template?.snapshot ?? {}));
  const left = stackTaken(leaving, stackKey);

  const source = to.toObject();
  const undo = Object.fromEntries(Object.keys(gained).map((path) => [path, foundry.utils.getProperty(source, path)]));
  undo["system.stacks"] = held;

  let reached = false;
  try {
    await to.update(gained);
    reached = true;
    await from.update(left);
  } catch (error) {
    console.warn(`${MODULE_ID} | a stack's move failed`, error);
    if (reached) await to.update(undo);
    return { ok: false, reason: "failed" };
  }
  return { ok: true, name: stack.template?.label ?? "", into: landed.key, merged };
}

/**
 * Convenience: point the group at ONE prototype. With no stacks yet
 * it creates the first; otherwise it re-points the primary stack. New callers
 * building a mixed unit should use `addStack` per troop type.
 */
export async function setPrototype(group, source, { count = 0 } = {}) {
  if (!isGroup(group) || !source) return false;
  const primary = group.system.primaryStack;
  if (!primary) return (await addStack(group, source, { count })) != null;
  return setStackPrototype(group, primary.key, source);
}

/**
 * Ensure a STACK has a WORLD actor to be the ActorDelta base (a compendium uuid
 * cannot be one — see docs/lib/GROUPS.md, "Member records ARE ActorDeltas").
 * Uses the stack's prototype if it already points at a world actor; otherwise
 * mints one from the snapshot (hidden, owned by nobody) and remembers it.
 *
 * @returns {Promise<Actor|null>}
 */
export async function ensureBaseActor(group, stackKey) {
  const stack = group.system.stackOf(stackKey);
  if (!stack) return null;
  const { actor, minted } = await resolveBaseActor(group, stack.template);
  if (minted) await patchStack(group, stackKey, (s) => (s.template.uuid = actor.uuid));
  return actor;
}

/**
 * Whether a stack's snapshot is its prototype document's own, so a base minted from it
 * is that document's and no group's: the prototype is still the document the snapshot
 * was taken from (same modified time), the stack's label is still its name, and the
 * snapshot is not one retaken from a base (which carries that base's marks). Any doubt
 * answers false, and a base minted for a patched stack is its group's alone.
 * @param {object} tmpl the stack's `template`
 * @param {Actor|null} document the library document `tmpl.uuid` names, or null
 */
function ownSnapshot(tmpl, document) {
  const modified = tmpl.snapshot?._stats?.modifiedTime;
  if (!document || !Number.isFinite(modified) || document._stats?.modifiedTime !== modified) return false;
  if (tmpl.snapshot.name !== document.name || (tmpl.label || document.name) !== document.name) return false;
  return !tmpl.snapshot.flags?.[MODULE_ID]?.templateFor;
}

/**
 * The world actor a stack template stands on, minted from its snapshot when it has
 * none, and not written to the group: a caller folding writes into one update records
 * the uuid itself. A base minted from a document is stamped with that document and
 * its modified time (`templateOf`), and the next stack standing on the same document
 * at the same time finds that base again, so one creature has one base however many
 * groups it stands in. Only a snapshot that is the document's own is shared
 * (`ownSnapshot`); a patched one gets a base of its own, never stamped or found.
 * A base is filed in the group's folder.
 * @param {Actor} group
 * @param {object} tmpl the stack's `template`
 * @returns {Promise<{actor: Actor|null, minted: boolean}>} `minted` is true where the
 *   template did not name the base (made now, or found by its stamp), so the caller records its uuid
 */
export async function resolveBaseActor(group, tmpl = {}) {
  let shelved = null;
  if (tmpl.uuid) {
    const existing = await fromUuid(tmpl.uuid);
    // A world Actor is a valid base; a token/compendium doc is not.
    if (existing?.documentName === "Actor" && !existing.pack) return { actor: existing, minted: false };
    if (existing?.documentName === "Actor") shelved = existing;
  }
  const snap = foundry.utils.deepClone(tmpl.snapshot ?? {});
  if (!snap.type) return { actor: null, minted: false }; // nothing to mint from
  const source = ownSnapshot(tmpl, shelved) ? { uuid: tmpl.uuid, modified: snap._stats.modifiedTime } : null;
  if (source) {
    const shared = game.actors.find((a) => {
      const of = a.flags?.[MODULE_ID]?.templateOf;
      return of?.uuid === source.uuid && of.modified === source.modified;
    });
    if (shared) return { actor: shared, minted: true };
  }
  delete snap._id;
  snap.name = tmpl.label || snap.name || "Group template";
  snap.folder = group.folder?.id ?? null;
  foundry.utils.setProperty(snap, "prototypeToken.actorLink", false);
  // Keep template actors out of the way and non-playable: owned by nobody, hidden.
  snap.ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE };
  foundry.utils.setProperty(snap, `flags.${MODULE_ID}.templateFor`, group.uuid);
  // A snapshot taken from a base carries that base's stamp, which names a document this one is not made from.
  if (source) foundry.utils.setProperty(snap, `flags.${MODULE_ID}.templateOf`, source);
  else if (snap.flags?.[MODULE_ID]) delete snap.flags[MODULE_ID].templateOf;
  const base = await Actor.implementation.create(snap);
  return { actor: base ?? null, minted: Boolean(base) };
}

/* -------------------------------------------- */
/*  Roster mutation (per stack)                  */
/* -------------------------------------------- */

/** A stack's hit-dice formula: from its own prototype snapshot, else 1d8. */
function stackHd(stack) {
  return stack?.template?.snapshot?.system?.hp?.hd || STOCK_HIT_DICE;
}

/**
 * A body's hit points: the printed figure the stack carries (`fixedHp`), else its
 *  hit dice rolled as the system rolls an unlinked monster's. Falls back to a
 *  single die's worth on error.
 */
async function rollBodyHp(stack) {
  const fixed = fixedHpOf(stack?.fixedHp);
  if (fixed !== null) return fixed;
  const hd = stackHd(stack);
  try {
    const roll = await new Roll(hd).evaluate();
    return roll.total;
  } catch {
    return 4;
  }
}

/** Whether a stack has a creature behind it: a prototype uuid or a snapshot of one. */
const hasCreature = (stack) => Boolean(stack?.template?.uuid || stack?.template?.snapshot?.type);

/** The localized warning for an individuate press that made nobody. */
export function materializeRefusal(group, stackKey) {
  const stack = isGroup(group) ? group.system.stackOf(stackKey) : null;
  if (stack && !hasCreature(stack)) return loc("warn.noCreatureMaterialize", { label: stackLabel(stack) });
  return loc("warn.noPristine");
}

/**
 * Turn `n` pristine bodies of ONE stack into roster records in ONE write — the
 * transition that first makes members individual. Each rolls its own HP (a body
 * is only worth its own hit points once it matters) into its delta. Does NOT
 * change `size.current` (the bodies already existed; they just gained records).
 *
 * Capped at the pristine that exist, so asking for more than the stack holds
 * returns what it could give rather than inventing bodies. A stack with no
 * creature behind it (no prototype uuid and no snapshot) materializes nothing:
 * there are no hit dice to roll.
 *
 * @param {object} [opts]
 * @param {string[]} [opts.names] a name per body, in order; absent → numbered
 * @param {object} [opts.extraDelta] merged into every new member's delta
 * @param {number[]} [opts.hp] printed hit points per body, in order: body k takes the
 *   k-th figure, and a body past the list's end takes the stack's own (`rollBodyHp`)
 * @returns {Promise<object[]>} the new member records
 */
export async function materializeMembers(group, stackKey, n, { names = [], extraDelta = {}, hp: printed = [] } = {}) {
  if (!isGroup(group)) return [];
  const stack = group.system.stackOf(stackKey);
  if (!stack) return [];
  if (!hasCreature(stack)) return [];
  const count = Math.min(Math.max(0, Math.floor(n)), group.system.pristineCountOf(stack));
  if (count <= 0) return [];

  const members = [];
  let ordinal = nextOrdinal(stack);
  for (let i = 0; i < count; i++) {
    const hp = fixedHpOf(printed[i]) ?? (await rollBodyHp(stack));
    members.push({
      key: foundry.utils.randomID(),
      ordinal: ordinal++,
      name: names[i] ?? "",
      delta: foundry.utils.mergeObject({ system: { hp: { value: hp, max: hp } } }, extraDelta, { inplace: false }),
      state: GROUP_STATE.materialized,
      tokenUuid: "",
      actorUuid: "",
      note: "",
    });
  }
  await patchStack(group, stackKey, (s) => s.roster.push(...members));
  return members;
}

/**
 * Make ONE pristine body individual.
 * @returns {Promise<object|null>} the new member record, or null if none pristine
 */
export async function materializeMember(group, stackKey, { name = "", extraDelta = {} } = {}) {
  const [member] = await materializeMembers(group, stackKey, 1, { names: [name], extraDelta });
  return member ?? null;
}

/**
 * Record `n` casualties in ONE stack, in one write. Bodies fall in the order
 * that costs the least to lose: pristine ones first (no record), then resting
 * records (→ `dead`), then deployed bodies last (token removed with them).
 * @returns {Promise<number>} casualties actually applied
 */
export async function applyCasualties(group, stackKey, n) {
  if (!isGroup(group) || !(n > 0)) return 0;
  const stack = group.system.stackOf(stackKey);
  if (!stack) return 0;
  const remove = Math.min(Math.floor(n), stack.size.current ?? 0);
  if (remove <= 0) return 0;

  // Pristine bodies absorb the first casualties without leaving a record; only
  // the remainder has to be taken out of the roster.
  const recorded = Math.max(0, remove - group.system.pristineCountOf(stack));
  const resting = (m) => (m.state === GROUP_STATE.materialized ? 0 : 1);
  const fated = [...group.system.livingRecordedOf(stack)]
    .sort((a, b) => resting(a) - resting(b) || byOrdinal(a, b))
    .slice(0, recorded);
  const keys = new Set(fated.map((m) => m.key));
  // Collect the tokens BEFORE the write, which is what clears the link naming them.
  const tokens = fated.map(memberToken).filter(Boolean);

  await patchStack(group, stackKey, (s) => {
    for (const m of s.roster) {
      if (!keys.has(m.key)) continue;
      m.state = GROUP_STATE.dead;
      m.tokenUuid = "";
      m.note = m.note || fellNote();
    }
    s.size.current = Math.max(0, (s.size.current ?? 0) - remove);
  });
  await removeTokens(tokens);
  Hooks.callAll(GROUP_HOOKS.CASUALTY, group, remove, stackKey);
  return remove;
}

/* -------------------------------------------- */
/*  Deploy / recall                              */
/* -------------------------------------------- */

/**
 * Tell the Judges a stack has no creature to place, in the whisper a group that
 * holds nothing to place gets. Sending it to the map places nothing of this stack
 * and leaves every other stack to go.
 */
async function warnNoCreature(group, stack) {
  await whisperJudges(group, loc("warn.noCreature", { name: group.name, label: stackLabel(stack) }));
}

/**
 * Lay a record's remembered size on a body's token data. A remembered width and
 * height arrive locked, which is what keeps the scene's auto-size off them. With
 * none, the size the prototype built is stamped as the module's, so a body nobody
 * resized is told from one a hand did. A remembered scale lays on the texture
 * and takes no lock.
 */
function applyBodySize(tokenData, kept) {
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  if (num(kept?.width) && num(kept?.height)) {
    Object.assign(tokenData, { width: kept.width, height: kept.height });
    foundry.utils.setProperty(tokenData, `flags.${MODULE_ID}.${FLAG_FOOTPRINT_LOCK}`, true);
  } else if (num(tokenData.width) && num(tokenData.height)) {
    foundry.utils.setProperty(tokenData, `flags.${MODULE_ID}.${FLAG_SIZE_STAMP}`, { width: tokenData.width, height: tokenData.height });
  }
  if (num(kept?.scaleX) && num(kept?.scaleY)) {
    tokenData.texture = { ...tokenData.texture, scaleX: kept.scaleX, scaleY: kept.scaleY };
  }
}

/**
 * Where a group's own Deploy puts its first body on a scene: on the group's own
 * token where the scene has one, else the centre of the playable area, not the
 * padded canvas. The anchor a press that sends a body out takes as `deploy`'s
 * `x` and `y`.
 *
 * @param {Actor} group
 * @param {Scene} scene
 * @returns {{x: number, y: number}}
 */
export function deployAnchor(group, scene) {
  const token = scene.tokens.find((t) => t.actorId === group.id);
  const at = token && settled(token);
  const rect = scene.dimensions?.sceneRect;
  return {
    x: at?.x ?? Math.floor(rect ? rect.x + rect.width / 2 : (scene.width ?? 0) / 2),
    y: at?.y ?? Math.floor(rect ? rect.y + rect.height / 2 : (scene.height ?? 0) / 2),
  };
}

/** The registered answer to "what does a body of this `gen.carry` row carry", or null. */
let carryResolver = null;

/**
 * Register the one function that tells a deploy what a stack's bodies carry.
 * `fn(group, stackKey, rowKey)` answers the item the `gen.carry` row `rowKey`
 * stands for: a plain Item source object, an array of them, or null where it
 * cannot name one (the bodies then go without it and keep their share). It may
 * be async. A feature that mints the items registers it; lib reads only this
 * slot. A second registration replaces the first, and `null` clears it.
 *
 * @param {((group: Actor, stackKey: string, rowKey: string) => object|object[]|null|Promise<object|object[]|null>)|null} fn
 * @returns {() => void} undoes this registration
 */
export function registerCarryResolver(fn) {
  carryResolver = typeof fn === "function" ? fn : null;
  return () => {
    if (carryResolver === fn) carryResolver = null;
  };
}

/** What the resolver answers for one row as item sources; empty on a null, a throw or a malformed answer. */
async function carriedItems(group, stackKey, rowKey) {
  let answer = null;
  try {
    answer = await carryResolver(group, stackKey, rowKey);
  } catch (error) {
    console.warn(`${MODULE_ID} | the carry resolver failed for ${rowKey}`, error);
  }
  return (Array.isArray(answer) ? answer : [answer]).filter((item) => item && typeof item === "object" && item.type);
}

/** Item sources as one body's own copies, each with an id of its own. */
const copiesOf = (items) => items.map((item) => ({ ...foundry.utils.deepClone(item), _id: foundry.utils.randomID() }));

/** A share as a count of bodies: a whole number, zero where it is no figure. */
const shareOf = (n) => (Number.isFinite(Number(n)) ? Math.max(0, Math.floor(Number(n))) : 0);

/**
 * Who of the bodies going out is given what the stack's `gen.carry` says its
 * bodies carry. For each row, every record of the roster that is stamped with it
 * (in any state, since a slot once spent is spent) counts against the row's
 * share; a body going out unstamped is given the row's items, and stamped, only
 * while that count is below the share. The stamp, never the delta, is what says
 * a body has had its item. A row the resolver cannot answer gives nothing and
 * spends no slot.
 *
 * @returns {Promise<Map<string, {rows: string[], items: object[]}>>} by member key
 */
async function planCarry(group, stackKey, stack, going) {
  const plan = new Map();
  const shares = Object.entries(stack?.gen?.carry ?? {});
  if (!carryResolver || !shares.length) return plan;
  for (const [rowKey, raw] of shares) {
    let spent = (stack.roster ?? []).filter((m) => m.carries?.includes(rowKey)).length;
    const slots = shareOf(raw);
    let answer = null;
    for (const member of going) {
      if (spent >= slots) break;
      if (member.carries?.includes(rowKey)) continue;
      answer ??= await carriedItems(group, stackKey, rowKey);
      if (!answer.length) break;
      const given = plan.get(member.key) ?? { rows: [], items: [] };
      given.rows.push(rowKey);
      given.items.push(...copiesOf(answer));
      plan.set(member.key, given);
      spent++;
    }
  }
  return plan;
}

/**
 * A delta with an addition laid on it, as a copy. `extra` merges by key as
 * `mergeObject` does, except `items`, whose entries join the delta's own list
 * (an entry replaces the one with its `_id`, so a body given the same item twice
 * holds it once); `items` is the carried list from `planCarry`, joined the same way.
 */
function giveDelta(delta, extra, items = []) {
  const out = foundry.utils.deepClone(delta ?? {});
  const { items: extraItems, ...rest } = extra && typeof extra === "object" ? extra : {};
  foundry.utils.mergeObject(out, rest);
  const added = [...(Array.isArray(extraItems) ? extraItems : []), ...items].map((item) => foundry.utils.deepClone(item));
  if (!added.length) return out;
  const list = Array.isArray(out.items) ? [...out.items] : [];
  for (const item of added) {
    const at = item?._id ? list.findIndex((own) => own?._id === item._id) : -1;
    if (at >= 0) list[at] = item;
    else list.push(item);
  }
  out.items = list;
  return out;
}

/**
 * Put `count` members of ONE stack onto a scene as unlinked tokens, each
 * carrying its member delta, hit points included. Resting records go out
 * first, then pristine bodies materialize on the way (they need a record to
 * hold their token link and rolled HP); stranded records are freed first so a
 * stack that took casualties can march again. One creation call and one
 * roster write however many bodies deploy.
 *
 * Two things are laid on the delta of whichever body goes, on its token and in
 * its record, so a gather (which folds the token's delta back) keeps both: the
 * caller's `extraDelta`, and the items a stack that records `gen.carry` says its
 * bodies carry (`registerCarryResolver`; a stamp on the record, `carries`, keeps
 * a body from being given a row's item twice, and no more bodies are given a
 * row's item than its share). With no resolver registered the bodies go plain.
 *
 * A stack whose generation recorded a mount (`gen.mount`) gets the mount's token
 * beside each body made, paired to it as its rider (`standMounts`). Those tokens
 * are not roster bodies: the answer and the `DEPLOYED` hook hold the riders alone.
 *
 * @param {Actor} group
 * @param {Scene} scene
 * @param {object} [opts]
 * @param {string} [opts.stackKey] which stack (default: the primary one)
 * @param {number} [opts.count] how many bodies to send out; Infinity sends every
 *   one the stack holds off the map
 * @param {number} [opts.x] the first body's top-left corner in the default
 *   placement, which seats the bodies on the free squares round it (`placeBodies`)
 * @param {number} [opts.y] as `x`
 * @param {object} [opts.stand] token data every body of the default placement
 *   starts from (`elevation`, `hidden`); the elevation also reads the squares
 * @param {(i: number) => {x: number, y: number}} [opts.place] the caller's own
 *   layout, asked once per body in order
 * @param {object|((member: object, i: number) => object|null)|null} [opts.extraDelta]
 *   merged into each going body's delta as `mergeObject` merges, its `items` joined
 *   to the body's own list by `_id`; a function is asked once per body in order
 * @param {string} [opts.carrying] a `gen.carry` row key: resting records stamped
 *   with it go before the others, so a press that needs its carrier sends it
 *   (ordinal order within each side)
 * @param {boolean} [opts.settles] mark an unmarked stack as the ground it is put on says
 * @returns {Promise<TokenDocument[]>}
 */
export async function deploy(group, scene, { stackKey, count = 1, x = 0, y = 0, stand = {}, place = null, extraDelta = null, carrying = null, settles = true } = {}) {
  if (!isGroup(group) || !scene) return [];
  const key = stackKey ?? group.system.primaryStack?.key;
  if (!key) return [];
  await reconcileStrandedMembers(group);
  const base = await ensureBaseActor(group, key);
  if (!base) {
    await warnNoCreature(group, group.system.stackOf(key));
    return [];
  }

  const wanted = Math.max(0, Math.floor(count));
  const stack = group.system.stackOf(key);
  // Resting records first — a body that has already diverged keeps its history
  // rather than a pristine one being spent beside it.
  const stamped = (m) => (carrying && m.carries?.includes(carrying) ? 0 : 1);
  const going = [...(stack?.roster ?? [])].filter((m) => m.state === GROUP_STATE.materialized).sort((a, b) => stamped(a) - stamped(b) || byOrdinal(a, b));
  going.length = Math.min(going.length, wanted);
  going.push(...(await materializeMembers(group, key, wanted - going.length)));
  if (!going.length) return [];

  // The default seats every going body at once, each by its own size: the squares round the anchor that are free of walls and of tokens.
  const squares = typeof place === "function"
    ? null
    : placeBodies(scene, { x, y, elevation: stand.elevation, level: stand.level }, going.map((m) => ({ w: m.tokenSize?.width ?? base.prototypeToken?.width ?? 1, h: m.tokenSize?.height ?? base.prototypeToken?.height ?? 1 })));
  const at = squares ? (i) => ({ ...stand, ...squares[i] }) : place;
  const named = group.system.stackOf(key);
  // What each body is given on top of its record's delta, worked out once and laid
  // on its token and (below) its record alike: the caller's, then what it carries.
  const carried = await planCarry(group, key, named, going);
  const given = new Map(going.map((member, i) => [member.key, { extra: typeof extraDelta === "function" ? extraDelta(member, i) : extraDelta, ...carried.get(member.key) }]));
  const toCreate = [];
  for (let i = 0; i < going.length; i++) {
    const member = going[i];
    const tokenData = (await base.getTokenDocument(at(i) ?? { x, y })).toObject();
    delete tokenData._id;
    tokenData.actorLink = false;
    tokenData.delta = giveDelta(member.delta, given.get(member.key).extra, given.get(member.key).items);
    tokenData.name = memberName(named, member);
    applyBodySize(tokenData, member.tokenSize);
    foundry.utils.setProperty(tokenData, `flags.${MODULE_ID}.${GROUP_FLAG}`, group.uuid);
    foundry.utils.setProperty(tokenData, `flags.${MODULE_ID}.${STACK_FLAG}`, key);
    foundry.utils.setProperty(tokenData, `flags.${MODULE_ID}.${MEMBER_FLAG}`, member.key);
    toCreate.push(tokenData);
  }

  // The system rolls every unlinked monster token it creates; the option keeps each record's hit points.
  const created = await scene.createEmbeddedDocuments("Token", toCreate, { [KEEP_HIT_POINTS_OPTION]: true });
  // Core promises no order for the tokens it returns, so each is matched by the key it carries.
  await patchStack(group, key, (s) => {
    for (const tokenDoc of created) {
      const record = s.roster.find((m) => m.key === tokenDoc?.getFlag(MODULE_ID, MEMBER_FLAG));
      if (!record) continue;
      const gift = given.get(record.key);
      record.delta = giveDelta(record.delta, gift?.extra, gift?.items);
      if (gift?.rows?.length) record.carries = [...new Set([...(record.carries ?? []), ...gift.rows])];
      record.state = GROUP_STATE.deployed;
      record.tokenUuid = tokenDoc.uuid;
    }
  });
  if (created.length) {
    if (settles) await settleStack(group, String(key), created.at(0));
    await standMounts({ group, stackKey: key, scene, riders: created, resolveBase: resolveBaseActor }).catch((error) => console.warn(`${MODULE_ID} | mounts were not placed`, error));
    Hooks.callAll(GROUP_HOOKS.DEPLOYED, group, created, key);
  }
  return created;
}

/** What a stack's row on the group sheet carries when it is dragged. */
export const STACK_DRAG_TYPE = `${MODULE_ID}.groupStack`;

/** Whether this seat can put a group's bodies on a map. */
export const canDeploy = (group) => Boolean(group?.isOwner) && game.user.can("TOKEN_CREATE");

/** Whether this seat can take a group's bodies off a map. */
export const canRecall = (group) => Boolean(group?.isOwner) && game.user.can("TOKEN_DELETE");

/** Whether this seat may see and press a row control: `gate: "owner"` asks the group's ownership only, any other control `canDeploy`. */
export const canPressControl = (group, control) => (control?.gate === "owner" ? Boolean(group?.isOwner) : canDeploy(group));

/** The registered answer to "what controls does this stack's row carry", or null. */
let stackRowControlFn = null;

/**
 * Register the one function that tells the group sheet what a stack's row carries
 * beside its own actions. `fn(group, stack)` answers an array of controls, or null
 * for none; a control is `{key, line, lineTip, img, label, tip, icon, variant, disabled,
 * gate, press}`: `line` is the words the row reads (with `lineTip` as its tooltip, and `img`, where given, a
 * picture drawn before it),
 * `label`, `tip` and `icon` (a Font Awesome class) the button (a blank `label`
 * draws the line alone), `disabled` a button held off, `gate` `"owner"` for a
 * control that sends no body out, and `press` the async
 * function a press runs (it is never put in a template; the sheet asks again by
 * `key` when the press lands). The sheet draws
 * them only where `canPressControl` answers true: `canDeploy` for a control with no
 * `gate`, the group's ownership alone for `gate: "owner"`. A feature that knows what a stack's
 * bodies carry registers it; lib reads only this slot. A second registration
 * replaces the first, and `null` clears it.
 *
 * @param {((group: Actor, stack: object) => object[]|null)|null} fn
 * @returns {() => void} undoes this registration
 */
export function registerStackRowControl(fn) {
  stackRowControlFn = typeof fn === "function" ? fn : null;
  return () => {
    if (stackRowControlFn === fn) stackRowControlFn = null;
  };
}

/**
 * The controls a stack's row carries, read from the registered function: each one
 * a plain object with a `key`, in the order answered. A null, a throw, no
 * registration or an entry with no key gives none of that entry.
 *
 * @param {Actor} group
 * @param {object} stack
 * @returns {object[]}
 */
export function stackRowControls(group, stack) {
  if (!stackRowControlFn) return [];
  let answer = null;
  try {
    answer = stackRowControlFn(group, stack);
  } catch (error) {
    console.warn(`${MODULE_ID} | the stack-row control reader failed`, error);
  }
  return (Array.isArray(answer) ? answer : []).filter((c) => c && typeof c === "object" && c.key);
}

/**
 * Press one of a stack's row controls by its key: only where this seat
 * `canPressControl` it. The control is read again, so the press acts on what the
 * row holds now.
 *
 * @param {Actor} group
 * @param {string} stackKey
 * @param {string} key the control's key
 * @param {Event} [event] the click, handed to the press
 * @returns {Promise<unknown>} what the press answered, or undefined where nothing ran
 */
export async function pressStackRowControl(group, stackKey, key, event) {
  const stack = group.system.stackOf(stackKey);
  const control = stack ? stackRowControls(group, stack).find((c) => c.key === key) : null;
  if (!control || !canPressControl(group, control) || control.disabled || typeof control.press !== "function") return undefined;
  return control.press(event);
}

/**
 * Deploy a dropped row's whole stack where core would seat a dropped actor: the
 * first body on the square core's drop position falls in, hidden where a Judge
 * holds Alt, the rest on the free squares round it. Every body stands on a
 * square, so Shift (core's unsnapped drop) moves only the square the first one
 * takes.
 */
async function deployDrop(board, { group: uuid, stackKey, x, y, elevation }, event) {
  const group = await fromUuid(uuid);
  if (!isGroup(group)) return;
  if (!canDeploy(group)) return notifyGuidance("warn", game.i18n.localize("ACKS-LIB.group.warn.noTokens"));
  if (!board.dimensions.rect.contains(x, y)) return;
  const base = await ensureBaseActor(group, stackKey);
  if (!base) return warnNoCreature(group, group.system.stackOf(stackKey));
  const scene = board.scene;
  const token = await base.getTokenDocument({}, { parent: scene });
  const anchor = CONFIG.Token.objectClass._getDropActorPosition(token, { x, y, elevation }, { snap: !event.shiftKey });
  const hidden = game.user.isGM && event.altKey;
  const made = await deploy(group, scene, { stackKey, count: Infinity, x: anchor.x, y: anchor.y, stand: { ...anchor, hidden } });
  board.tokens.activate();
  ui.notifications.info(game.i18n.format("ACKS-LIB.group.info.deployed", { n: made.length }));
}

/**
 * A stack's row dropped on the map deploys. The hook cannot wait on the work, so
 * it answers at once, and false ends the drop there.
 */
export function registerStackDrop() {
  Hooks.on("dropCanvasData", (board, data, event) => {
    if (data?.type !== STACK_DRAG_TYPE) return true;
    deployDrop(board, data, event).catch((error) => console.error(`${MODULE_ID} | stack drop failed`, error));
    return false;
  });
}

/**
 * Fold every deployed member of the group (across all stacks) back into its
 * stack: read the token's delta (minus derived effects), store it on the member,
 * drop the member to a casualty if it came back down (`fell`), and delete the token.
 * Reconciles by the group flag so a token orphaned by a crash is still
 * collected; the stack flag routes it back to the right stack's roster.
 *
 * Every group inside this one is recalled with it, each body folding into the
 * group whose flag it carries.
 *
 * A body's mount (`group-mount.mjs`) comes off with it: its token is deleted
 * with its rider's and its delta, hit points included, is stored on the rider's
 * record. A mount that is down (`fell`), and the mount of a rider that
 * fell, stay on the scene unpaired; the first is recorded dead and not placed
 * again.
 *
 * @returns {Promise<{recalled:number, casualties:number}>} the totals over the
 *   group and every group inside it
 */
export async function recall(group, { scene = null } = {}) {
  if (!isGroup(group)) return { recalled: 0, casualties: 0 };
  const scenes = scene ? [scene] : [...(game.scenes ?? [])];
  const out = [];
  const collected = [];
  const unpaired = [];
  const mounted = mountedBodies(scenes);

  for (const owner of groupTree(group)) {
    const folds = [];
    for (const token of deployedBodies(owner, scenes)) {
      const stackKey = token.getFlag(MODULE_ID, STACK_FLAG) ?? owner.system.primaryStack?.key;
      const memberKey = token.getFlag(MODULE_ID, MEMBER_FLAG);
      const fold = foldOf(token, owner, stackKey, memberKey);
      const mount = gatherMount(mounted.get(riderKey(owner.uuid, stackKey, memberKey)), fold);
      folds.push(fold);
      collected.push(token, ...mount.remove);
      unpaired.push(...mount.unpair);
    }
    if (folds.length) out.push({ owner, folds });
  }
  if (!out.length) return { recalled: 0, casualties: 0 };
  // A body folded back while its token stays standing is in two places, so a seat Foundry would refuse the delete writes nothing.
  if (!canRecall(group)) {
    notifyGuidance("warn", game.i18n.localize("ACKS-LIB.group.warn.noTokenDelete"));
    return { recalled: 0, casualties: 0 };
  }

  // Stash before destroy: one write folds each group's bodies back in, and only
  // then do the tokens come off the canvas.
  const done = [];
  for (const { owner, folds } of out) done.push({ owner, recalled: folds.length, casualties: await foldMembers(owner, folds) });
  await removeTokens(collected);
  await unpairMounts(unpaired);
  for (const { owner, recalled, casualties } of done) Hooks.callAll(GROUP_HOOKS.RECALLED, owner, { recalled, casualties });
  return {
    recalled: done.reduce((n, d) => n + d.recalled, 0),
    casualties: done.reduce((n, d) => n + d.casualties, 0),
  };
}

/* -------------------------------------------- */
/*  Detach / absorb                              */
/* -------------------------------------------- */

/**
 * Promote a member of ONE stack to a standalone actor (snapshot ⊕ delta): the
 * mercenary who becomes a henchman, the kobold who becomes a named villain. The
 * body leaves its stack — `size.current` drops by one and the record is kept as
 * `detached` for provenance, pointing at the new actor.
 *
 * @returns {Promise<Actor|null>}
 */
export async function detach(group, stackKey, memberKey, { folder = null } = {}) {
  const stack = group.system.stackOf(stackKey);
  const member = stack?.roster.find((m) => m.key === memberKey);
  if (!member || member.state === GROUP_STATE.detached) return null;

  const snap = foundry.utils.deepClone(stack.template?.snapshot ?? {});
  if (!snap.type) return null;
  delete snap._id;
  // The member delta overlays the snapshot as a token's delta overlays its base actor: every
  // embedded collection takes a delta record whole over its base record and drops a tombstone's,
  // and the rest merges. `applyDelta` reads only `delta.parent` (null, so the base is never
  // returned as is), `delta.toObject()` and `baseActor.toObject()`, and returns an unparented
  // Actor document built from the result.
  const laid = foundry.documents.BaseActorDelta.applyDelta(
    { parent: null, toObject: () => cleanDelta(member.delta) },
    { toObject: () => snap },
  );
  const data = laid.toObject();
  delete data._id;
  // The snapshot of a stack's own base carries that base's marks; the actor made from it is nobody's template or prototype.
  if (data.flags?.[MODULE_ID]) for (const flag of ["templateFor", "templateOf", ORG_PROTOTYPE_FLAG]) delete data.flags[MODULE_ID][flag];
  data.name = member.name || memberName(stack, member);
  data.folder = folder ?? null;
  foundry.utils.setProperty(data, "prototypeToken.actorLink", true);
  // Its stack spoke for the body until now; the actor carries the mark itself.
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.${IN_LAIR_FLAG}`, stackLair(stack));

  const actor = await Actor.implementation.create(data);
  if (!actor) return null;
  await patchMember(group, stackKey, memberKey, (m) => {
    m.state = GROUP_STATE.detached;
    m.actorUuid = actor.uuid;
    m.tokenUuid = "";
  });
  await patchStack(group, stackKey, (s) => (s.size.current = Math.max(0, (s.size.current ?? 0) - 1)));
  Hooks.callAll(GROUP_HOOKS.DETACHED, group, actor, member);
  return actor;
}
