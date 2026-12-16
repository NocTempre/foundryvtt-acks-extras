// @ts-check
/**
 * The Foundry-free write plans of a generated organisation (docs/lib/ORGANISATION.md,
 * "The Roll, Add and Edit plans"): the Roll that fills an empty row from a rolled
 * tree of units, the Add of an empty row, the Edit of a filled one, and the Start chart of a
 * plain group's stacks with the Undo of it. Pure, over
 * plain rows and a plain tree the generating feature hands in, so it imports
 * under Node. It names no
 * creature, unit or rank: every word, count and figure arrives in the tree.
 *
 * A plan is `{ok, reason?, ops, ...}` in `org-tree-logic.mjs`'s format, and an
 * executor carries `ops` out in order. Documents the plan makes do not exist yet,
 * so it names them by a **ref**, a string `"new:<id>"`: the executor creates the
 * document each `createGroup`, `prototype` and `makeActor` op names, remembers its
 * uuid under the ref, and substitutes that uuid wherever the ref stands later,
 * including a row's `holderUuid`. The ops of a Roll, in the order they come:
 *
 * - `{op: "prototype", ref, key, spec}`: one creature to mint, once for each
 *   distinct `key` (the tree's `prototypes` are deduped by it), so identical
 *   creatures across the whole roll share one prototype. An executor may find a
 *   world prototype already carrying `key` and answer its uuid for the ref.
 * - `{op: "createGroup", ref, name}` and `{op: "parent", uuid, parentUuid}`: a
 *   group for each filled row, nested as the rows nest.
 * - `{op: "addStack", group, prototype, count, gen, fixedHp?, mount?, carry?,
 *   speakers?}`, or `{op: "addLabelledStack", group, label, count, gen, fixedHp?}`
 *   for a creature no entry answered. `prototype` is a ref, or a library uuid.
 * - `{op: "makeActor", ref, spec, role, ...}` and `{op: "setOfficer", group,
 *   officer, moraleBonus, level?}`: a leader is an actor, never a stack; the first of a
 *   unit's leaders is its group's officer, and its morale part goes with it. `level`,
 *   where the op carries one, is written as the group's officer level.
 * - `{op: "update", uuid, update}`: the host's rows (`system.units`), and, for a
 *   faction host and its top row, its `system.leaderUuid`.
 * - `{op: "addOccupant", place, actor}`: the roll's top group onto a roster.
 *
 * The tree: `{top, prototypes, gen, treasure, findings}`; a unit node is `{key,
 * word, kind, shareKind?, label, camp, whole?, trait, troop, officers, stacks, children}`.
 * A `whole` node is written with its parent at every scope, as a camp is, and is a row of its
 * own: its group holds its stacks, and nothing beneath it waits to be rolled.
 */
import { MODULE_ID } from "./constants.mjs";
import { blankRow, copyRows, nodesOf, planAdd, subtreeKeys } from "./org-tree-logic.mjs";

/** @typedef {import("./org-tree-logic.mjs").OrgOp} OrgOp */
/** @typedef {import("./org-tree-logic.mjs").UnitGen} UnitGen */
/** @typedef {import("./org-tree-logic.mjs").UnitRow} UnitRow */
/** @typedef {import("./org-tree-logic.mjs").UnitRowSource} UnitRowSource */

/** @typedef {{proto: string, role?: string, troop?: string, moraleBonus?: number | null, gear?: string[], mount?: {proto: string}, speaksCommon?: boolean | null}} TreeOfficer  A leader of a rolled unit. */

/** @typedef {{proto: string, count: number, label?: string, gen?: UnitGen, fixedHp?: number | null, mount?: {proto: string, perBody?: number}, carry?: Record<string, unknown>, speakers?: unknown}} TreeStack  One stack of bodies a rolled unit holds. */

/** @typedef {{kind?: string, uuid?: string, label?: string, [field: string]: unknown}} TreeProto  One creature a tree names: a library entry, a label, or a spec to mint. */

/** @typedef {{camp?: boolean, whole?: boolean, children?: TierNode[]}} TierNode  What a unit's tier is read from. */

/**
 * @typedef {object} TreeNode  One unit of a rolled tree.
 * @property {string} [key]
 * @property {string} [word]
 * @property {string} [kind]
 * @property {string} [shareKind]
 * @property {string} [label]
 * @property {boolean} [camp]
 * @property {boolean} [whole]
 * @property {string} [trait]
 * @property {string} [troop]
 * @property {TreeOfficer[]} [officers]
 * @property {TreeStack[]} [stacks]
 * @property {TreeNode[]} [children]
 */

/** @typedef {{top: TreeNode, prototypes?: Record<string, TreeProto>, gen?: UnitGen, treasure?: object | null, findings?: object[]}} RollTree  What the generating feature rolled. */

/** @typedef {{op: "prototype", ref: string, key: string, spec: TreeProto}} PrototypeOp */
/** @typedef {{op: "createGroup", ref: string, name: string}} CreateGroupOp */
/** @typedef {{op: "addStack", group: string, prototype: string | null, count: number, gen: UnitGen, fixedHp?: number, mount?: {prototype: string | null, perBody: number}, carry?: Record<string, unknown>, speakers?: unknown}} AddStackOp */
/** @typedef {{op: "addLabelledStack", group: string, label: string, count: number, gen: UnitGen, fixedHp?: number}} AddLabelledStackOp */
/** @typedef {{op: "makeActor", ref: string, spec: string | null, role: string | undefined, troop: string, trait: string, group?: string, gear?: string[], mount?: {prototype: string | null}, speaksCommon?: boolean}} MakeActorOp */
/** @typedef {{op: "setOfficer", group: string, officer: string, moraleBonus: number | null, level?: number}} SetOfficerOp */
/** @typedef {{op: "setStack", group: string, stack: string, count?: number, prototype?: string, thrown?: number[]}} SetStackOp */
/** @typedef {OrgOp | PrototypeOp | CreateGroupOp | AddStackOp | AddLabelledStackOp | MakeActorOp | SetOfficerOp | SetStackOp} RollOp  One write of a plan. */

/**
 * A refused plan: the reason and no ops.
 * @template {string} R
 * @param {R} reason
 * @returns {{ok: false, reason: R, ops: never[]}}
 */
const REFUSED = (reason) => ({ ok: false, reason, ops: [] });

/**
 * The flag key under `flags["acks-extras"]` on a host holding the record of the Roll whose top
 * unit IS the host (`planRoll`'s `topIsHost`): the record a top unit's row would have carried
 * (the template, variant, rules, trait, tier and the leader's role). A host with no row for its
 * top unit has nowhere else to keep it, and the chart's Roll, Make and recipe tool read it from
 * here after the rows' own records.
 */
export const ORG_GEN_FLAG = "organisationGen";

/**
 * The module flag key a minted prototype carries, holding its prototype key. It is
 * how a later Roll finds the actor again instead of making a second one, and the
 * only mark that lets Delete remove an actor: a library entry or an actor a hand
 * made carries none.
 */
export const ORG_PROTOTYPE_FLAG = "organisationPrototype";

/**
 * How many levels of units a node holds beneath it, itself not counted: 0 for a unit of
 * bodies, 1 for a unit of those, and on. A camp and a `whole` node are no unit. It is the rank a
 * unit stands at, read from the evaluated line, so a row keeps it before the units beneath are rolled.
 * @param {TierNode} node
 * @returns {number}
 */
export const tierOf = (node) => Math.max(-1, ...(node.children ?? []).filter((c) => !c.camp && !c.whole).map(tierOf)) + 1;

/**
 * What a roll fixed for a unit, as the unit's row records it: the share it took, the
 * troop and the trait, and its tier. An empty row reads the first three as what an
 * ancestor's roll decided for it; a filled row keeps them to show, and to tell a hand's
 * change from the roll's.
 * @param {TreeNode} node
 * @returns {UnitGen}
 */
const pickedOf = (node) => ({
  ...(node.shareKind ? { shareKind: node.shareKind } : {}),
  ...(node.troop ? { troop: node.troop } : {}),
  ...(node.trait ? { trait: node.trait } : {}),
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a blank part reads as "part" too
  ...(node.whole ? { part: node.stacks?.[0]?.gen?.part || "part" } : {}),
  ...(node.camp || node.whole ? {} : { tier: tierOf(node) }),
  ...leaderRecord(node),
});

/**
 * The unit's first officer as its row records it, so a leader made later by hand is the one
 * the roll would have made: the template role it took, the troop it was made under and the
 * morale part that goes with it. Empty for a unit with no officer.
 * @param {{officers?: TreeOfficer[]} | null | undefined} node a tree node
 * @returns {{leader?: {role: string, troop: string, moraleBonus?: number}}}
 */
export function leaderRecord(node) {
  const first = node?.officers?.[0];
  if (!first?.role) return {};
  const bonus = first.moraleBonus;
  return { leader: { role: first.role, troop: first.troop ?? "", ...(typeof bonus === "number" && Number.isInteger(bonus) ? { moraleBonus: bonus } : {}) } };
}

/**
 * The next keys no row holds: `u1`, `u2`, and on, skipping every key in `taken`.
 * @param {Iterable<string>} taken
 * @returns {() => string}
 */
export function keySource(taken) {
  const used = new Set(taken);
  let n = 0;
  return () => {
    do n += 1;
    while (used.has(`u${n}`));
    used.add(`u${n}`);
    return `u${n}`;
  };
}

/**
 * The Roll: fill an empty row from a rolled tree, or start a chart with it. With
 * `scope: "one"` only the row's own unit is filled (its group, bodies, leader
 * and camp) and each unit beneath it becomes an empty row that waits to be
 * rolled; with `"below"` every unit beneath is filled too. A row with a holder is
 * never rolled again. Nothing outside the row and its new descendants is touched.
 *
 * @param {object} [args]
 * @param {{uuid: string, kind: "faction"|"group"}|null} [args.host] the chart's host; null makes the top unit's group the host
 * @param {ReadonlyArray<UnitRowSource> | null} [args.rows] the host's rows
 * @param {string} [args.rowKey] the empty row to fill; blank starts a new top row
 * @param {RollTree | null} [args.tree] what the generating feature rolled
 * @param {"one"|"below"} [args.scope]
 * @param {Record<string, string>} [args.labels] words for rows and groups, by unit word; `camp` for the camp. The caller localises
 * @param {string} [args.placeUuid] a place whose roster the top group is put on
 * @param {string} [args.topHolder] an existing group that is the top unit's group: no group is made for the top, and the stacks, leader and officer go on this one. The host group itself, for a root group whose empty top row waits to be rolled; ignored for a row below the top and under `topIsHost`
 * @param {boolean} [args.topIsHost] the top unit IS the host: it gets no row and no group, its officers are made and the first becomes the host's `system.leaderUuid`, its children are top rows on the host, a named target row is consumed (the rows replace it), `placeUuid` takes each of those rows' groups, and the top's record is written to the host under `ORG_GEN_FLAG`. Refused as `noHost` with no host, `notFaction` when the host is no faction, `notTop` when the target row has a parent row and `topHoldsStacks` when the top holds stacks, since a host holds none
 * @param {(() => string) | null} [args.newKey] row keys, one per call
 * @returns {{ok: boolean, reason?: "noTree"|"noRow"|"filled"|"noHost"|"notFaction"|"notTop"|"topHoldsStacks", ops: RollOp[], rows?: UnitRow[], groups?: Record<string, string>, treasure?: object | null, findings?: object[]}}
 */
export function planRoll(args = {}) {
  const { host = null, rows = null, rowKey = "", tree = null, scope = "one", topIsHost = false, newKey = null } = args;
  if (!tree?.top) return REFUSED("noTree");
  const list = copyRows(rows);
  const target = rowKey ? list.find((r) => r.key === rowKey) : undefined;
  const refusal = rollRefusal({ host, top: tree.top, rowKey, target, topIsHost });
  if (refusal) return REFUSED(refusal);
  const { filled, empties } = collectNodes(tree.top, scope, topIsHost);
  const rowKeyOf = assignRowKeys({ top: tree.top, filled, empties, target, fresh: newKey ?? keySource(list.map((r) => r.key)) });
  const parentRowKey = target?.parentKey ?? "";

  const ctx = newContext(tree, args.labels);
  createGroups(ctx, filled, reusedTopGroup(args.topHolder, parentRowKey, topIsHost));
  nestGroups(ctx, filled, holderOfRow(list, parentRowKey));
  fillGroups(ctx, filled, topIsHost);
  const out = rollRows(ctx, { filled, empties, rowKeyOf, target, list, parentRowKey, topIsHost });
  finishRoll(ctx, { host, out, filled, parentRowKey, topIsHost, placeUuid: args.placeUuid });
  return { ok: true, ops: ctx.ops, rows: out, groups: groupsByRow(ctx, filled, rowKeyOf), treasure: tree.treasure ?? null, findings: tree.findings ?? [] };
}

/**
 * The group a row holds, blank for no such row or an empty one.
 * @param {UnitRow[]} list
 * @param {string} key
 * @returns {string}
 */
function holderOfRow(list, key) {
  return key ? (list.find((r) => r.key === key)?.holderUuid ?? "") : "";
}

/**
 * Each filled node's group, by the key of its row.
 * @param {RollContext} ctx
 * @param {TreeNode[]} filled
 * @param {Map<TreeNode, string>} rowKeyOf
 * @returns {Record<string, string>}
 */
function groupsByRow(ctx, filled, rowKeyOf) {
  /** @type {Record<string, string>} */
  const groups = {};
  for (const node of filled) groups[rowKeyOf.get(node) ?? ""] = groupFor(ctx, node);
  return groups;
}

/**
 * A Roll's shared state, nothing yet written.
 * @param {RollTree} tree
 * @param {Record<string, string>} [labels]
 * @returns {RollContext}
 */
function newContext(tree, labels = {}) {
  return { tree, labels, ops: [], protoRef: new Map(), serial: 0, groupOf: new Map(), actorOf: new Map() };
}

/**
 * The group the top unit reuses, or null for one of its own. The top unit's group is the host's
 * own where the caller names it: the one write the top row's holder is, and no group of its own to
 * nest or leave behind.
 * @param {string | undefined} topHolder
 * @param {string} parentRowKey
 * @param {boolean} topIsHost
 * @returns {string | null}
 */
function reusedTopGroup(topHolder, parentRowKey, topIsHost) {
  return topHolder && !parentRowKey && !topIsHost ? topHolder : null;
}

/**
 * The row key of every filled node and every empty one: the target's own for the top.
 * @param {{top: TreeNode, filled: TreeNode[], empties: TreeNode[], target: UnitRow | undefined, fresh: () => string}} facts
 * @returns {Map<TreeNode, string>}
 */
function assignRowKeys({ top, filled, empties, target, fresh }) {
  /** @type {Map<TreeNode, string>} */
  const rowKeyOf = new Map();
  for (const node of filled) rowKeyOf.set(node, node === top ? (target?.key ?? fresh()) : fresh());
  for (const node of empties) rowKeyOf.set(node, fresh());
  return rowKeyOf;
}

/**
 * The writes that close a Roll: the host's rows, the faction's leader, the roster the top group goes onto.
 * @param {RollContext} ctx
 * @param {object} facts
 * @param {{uuid: string, kind: string} | null} facts.host
 * @param {UnitRow[]} facts.out the host's rows after the Roll
 * @param {TreeNode[]} facts.filled
 * @param {string} facts.parentRowKey
 * @param {boolean} facts.topIsHost
 * @param {string | undefined} [facts.placeUuid]
 */
function finishRoll(ctx, { host, out, filled, parentRowKey, topIsHost, placeUuid = "" }) {
  const { tree } = ctx;
  /** @type {Record<string, unknown>} */
  const hostUpdate = { "system.units": out };
  if (topIsHost) hostUpdate[`flags.${MODULE_ID}.${ORG_GEN_FLAG}`] = { ...tree.gen, tier: tierOf(tree.top), ...leaderRecord(tree.top) };
  ctx.ops.push({ op: "update", uuid: host?.uuid ?? groupFor(ctx, tree.top), update: hostUpdate });
  const chief = tree.top.officers?.[0];
  if (host?.kind === "faction" && !parentRowKey && chief) ctx.ops.push({ op: "update", uuid: host.uuid, update: { "system.leaderUuid": ctx.actorOf.get(chief) } });
  if (!placeUuid) return;
  const topRoots = filled.filter((n) => (tree.top.children ?? []).includes(n));
  for (const node of topIsHost ? topRoots : [tree.top]) ctx.ops.push({ op: "addOccupant", place: placeUuid, actor: groupFor(ctx, node) });
}

/**
 * @typedef {object} RollContext  What the phases of one Roll share.
 * @property {RollTree} tree
 * @property {Record<string, string>} labels
 * @property {RollOp[]} ops  the plan's writes, in order
 * @property {Map<string, string>} protoRef  prototype key to the ref its `prototype` op named
 * @property {number} serial  the last number a ref took
 * @property {Map<TreeNode, string>} groupOf  each filled node's group ref or uuid
 * @property {Map<TreeOfficer, string>} actorOf  each officer's `makeActor` ref
 */

/**
 * Why a Roll is refused before anything is planned, or null.
 * @param {{host: {uuid: string, kind: string} | null, top: TreeNode, rowKey: string, target: UnitRow | undefined, topIsHost: boolean}} facts
 * @returns {"noRow"|"filled"|"noHost"|"notFaction"|"notTop"|"topHoldsStacks"|null}
 */
function rollRefusal({ host, top, rowKey, target, topIsHost }) {
  if (rowKey && !target) return "noRow";
  if (target?.holderUuid) return "filled";
  if (!topIsHost) return null;
  if (!host?.uuid) return "noHost";
  if (host.kind !== "faction") return "notFaction";
  if (target?.parentKey) return "notTop";
  return (top.stacks ?? []).length ? "topHoldsStacks" : null;
}

/**
 * Which nodes are filled, in top-down order, and which become empty rows.
 * @param {TreeNode} top
 * @param {"one"|"below"} scope
 * @param {boolean} topIsHost a top that is the host is no node of the chart: the units it holds stand at the top of it
 * @returns {{filled: TreeNode[], empties: TreeNode[]}}
 */
function collectNodes(top, scope, topIsHost) {
  /** @type {TreeNode[]} */
  const filled = [];
  /** @type {TreeNode[]} */
  const empties = [];
  /**
   * @param {TreeNode} node
   * @param {number} depth
   */
  const visit = (node, depth) => {
    filled.push(node);
    for (const child of node.children ?? []) {
      if (scope === "below" || depth > 0 || child.camp || child.whole) visit(child, depth + 1);
      else empties.push(child);
    }
  };
  visit(top, 0);
  if (topIsHost) filled.shift();
  return { filled, empties };
}

/**
 * The next ref a Roll hands out.
 * @param {RollContext} ctx
 * @param {string} kind
 * @returns {string}
 */
function newRef(ctx, kind) {
  ctx.serial += 1;
  return `new:${kind}${ctx.serial}`;
}

/**
 * A node's group, ref or uuid.
 * @param {RollContext} ctx
 * @param {TreeNode} node
 * @returns {string}
 */
const groupFor = (ctx, node) => ctx.groupOf.get(node) ?? "";

/**
 * The ref or uuid a prototype key stands for: a library entry's uuid, or the ref of the one
 * `prototype` op a creature's first use writes.
 * @param {RollContext} ctx
 * @param {string} key
 * @returns {string | null}
 */
function refOfProto(ctx, key) {
  const spec = ctx.tree.prototypes?.[key];
  if (!spec) return null;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a blank uuid names no entry
  if (spec.kind === "entry") return spec.uuid || null;
  let ref = ctx.protoRef.get(key);
  if (ref === undefined) {
    ref = newRef(ctx, "p");
    ctx.protoRef.set(key, ref);
    ctx.ops.push({ op: "prototype", ref, key, spec: { ...spec } });
  }
  return ref;
}

/**
 * The words a node's row and group carry.
 * @param {RollContext} ctx
 * @param {TreeNode} node
 * @returns {string}
 */
function nameOf(ctx, node) {
  const word = node.camp ? "camp" : node.word;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a blank word or label falls through to the next name
  return (word === undefined ? undefined : ctx.labels[word]) || node.label || node.word || "";
}

/**
 * The node whose children hold this one, among the filled nodes.
 * @param {TreeNode[]} filled
 * @param {TreeNode} node
 * @returns {TreeNode | undefined}
 */
const parentNode = (filled, node) => filled.find((n) => (n.children ?? []).includes(node));

/**
 * One `createGroup` op for each filled node, but the top's own group where the caller names one.
 * @param {RollContext} ctx
 * @param {TreeNode[]} filled
 * @param {string | null} reusedTop the existing group that is the top unit's group
 */
function createGroups(ctx, filled, reusedTop) {
  for (const node of filled) {
    if (reusedTop !== null && node === ctx.tree.top) {
      ctx.groupOf.set(node, reusedTop);
      continue;
    }
    const g = newRef(ctx, "g");
    ctx.groupOf.set(node, g);
    ctx.ops.push({ op: "createGroup", ref: g, name: nameOf(ctx, node) });
  }
}

/**
 * The `parent` ops that nest each group in its parent unit's, and the top under its row's parent group.
 * @param {RollContext} ctx
 * @param {TreeNode[]} filled
 * @param {string} parentHolder the group the top row's parent row holds, blank for none
 */
function nestGroups(ctx, filled, parentHolder) {
  for (const node of filled) {
    const parent = node === ctx.tree.top ? null : parentNode(filled, node);
    if (parent) ctx.ops.push({ op: "parent", uuid: groupFor(ctx, node), parentUuid: groupFor(ctx, parent) });
    else if (node === ctx.tree.top && parentHolder) ctx.ops.push({ op: "parent", uuid: groupFor(ctx, node), parentUuid: parentHolder });
  }
}

/**
 * The `makeActor` op of one officer.
 * @param {RollContext} ctx
 * @param {TreeOfficer} o
 * @param {TreeNode} node
 * @param {string} group blank where the officer belongs to no group
 */
function makeOfficer(ctx, o, node, group) {
  const a = newRef(ctx, "a");
  ctx.actorOf.set(o, a);
  /** @type {MakeActorOp} */
  const made = { op: "makeActor", ref: a, spec: refOfProto(ctx, o.proto), role: o.role, troop: o.troop ?? "", trait: node.trait ?? "", ...(group ? { group } : {}) };
  if (o.gear?.length) made.gear = [...o.gear];
  if (o.mount) made.mount = { prototype: refOfProto(ctx, o.mount.proto) };
  if (o.speaksCommon != null) made.speaksCommon = o.speaksCommon;
  ctx.ops.push(made);
}

/**
 * The stack op of each stack a node holds: a labelled one for a creature no entry answered.
 * @param {RollContext} ctx
 * @param {TreeNode} node
 * @param {string} group
 */
function addStacks(ctx, node, group) {
  for (const s of node.stacks ?? []) {
    const spec = ctx.tree.prototypes?.[s.proto];
    if (spec?.kind === "label") {
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a blank stack label falls back to the entry's
      const labelName = s.label || spec.label || "";
      /** @type {AddLabelledStackOp} */
      const labelled = { op: "addLabelledStack", group, label: labelName, count: s.count, gen: { ...s.gen, rolled: s.count } };
      if (s.fixedHp != null) labelled.fixedHp = s.fixedHp;
      ctx.ops.push(labelled);
    } else {
      /** @type {AddStackOp} */
      const stack = { op: "addStack", group, prototype: refOfProto(ctx, s.proto), count: s.count, gen: { ...s.gen, rolled: s.count } };
      if (s.fixedHp != null) stack.fixedHp = s.fixedHp;
      if (s.mount) stack.mount = { prototype: refOfProto(ctx, s.mount.proto), perBody: s.mount.perBody ?? 1 };
      if (s.carry) stack.carry = { ...s.carry };
      if (s.speakers != null) stack.speakers = s.speakers;
      ctx.ops.push(stack);
    }
  }
}

/**
 * The stacks and officers of every filled node, in top-down order.
 * @param {RollContext} ctx
 * @param {TreeNode[]} filled
 * @param {boolean} topIsHost its officers are made with no group: the first is the host's leader
 */
function fillGroups(ctx, filled, topIsHost) {
  for (const node of filled) {
    const group = groupFor(ctx, node);
    addStacks(ctx, node, group);
    (node.officers ?? []).forEach((o, i) => {
      makeOfficer(ctx, o, node, group);
      if (i === 0) ctx.ops.push({ op: "setOfficer", group, officer: ctx.actorOf.get(o) ?? "", moraleBonus: o.moraleBonus ?? null });
    });
  }
  if (topIsHost) for (const o of ctx.tree.top.officers ?? []) makeOfficer(ctx, o, ctx.tree.top, "");
}

/**
 * The host's rows after the Roll: the target filled (the record rides on it), its descendants new, the empties waiting.
 * @param {RollContext} ctx
 * @param {object} facts
 * @param {TreeNode[]} facts.filled
 * @param {TreeNode[]} facts.empties
 * @param {Map<TreeNode, string>} facts.rowKeyOf
 * @param {UnitRow | undefined} facts.target the row filled, if any
 * @param {UnitRow[]} facts.list the host's rows now
 * @param {string} facts.parentRowKey
 * @param {boolean} facts.topIsHost
 * @returns {UnitRow[]}
 */
function rollRows(ctx, { filled, empties, rowKeyOf, target, list, parentRowKey, topIsHost }) {
  const keyOf = (/** @type {TreeNode} */ node) => rowKeyOf.get(node) ?? "";
  const out = list.filter((r) => r.key !== target?.key);
  // A target that is consumed (a top that is the host has no row) leaves no parent: the rows hand-added beneath it stand at the top.
  if (topIsHost && target) for (const r of out) if (r.parentKey === target.key) r.parentKey = "";
  const insertAt = target ? list.findIndex((r) => r.key === target.key) : out.length;
  /** @type {UnitRow[]} */
  const written = filled.map((node) => {
    const parent = node === ctx.tree.top ? null : parentNode(filled, node);
    return filledRow(ctx, node, { key: keyOf(node), parentKey: parent ? keyOf(parent) : parentRowKey, target });
  });
  for (const node of empties) {
    const parent = parentNode(filled, node);
    const row = blankRow(keyOf(node), { parentKey: parent ? keyOf(parent) : parentRowKey, label: nameOf(ctx, node), kind: node.kind ?? node.word ?? "" });
    row.gen = pickedOf(node);
    written.push(row);
  }
  out.splice(insertAt, 0, ...written);
  return out;
}

/**
 * The row of one filled node: the target's own for the top, else a new one.
 * @param {RollContext} ctx
 * @param {TreeNode} node
 * @param {{key: string, parentKey: string, target: UnitRow | undefined}} facts
 * @returns {UnitRow}
 */
function filledRow(ctx, node, { key, parentKey, target }) {
  const isTop = node === ctx.tree.top;
  const row = isTop && target ? { ...target } : blankRow(key);
  row.key = key;
  row.parentKey = parentKey;
  row.label = isTop && target?.label ? target.label : nameOf(ctx, node);
  row.kind = node.camp ? "" : (node.kind ?? node.word ?? "");
  row.holderUuid = groupFor(ctx, node);
  row.gen = isTop ? { ...ctx.tree.gen, tier: tierOf(node), ...leaderRecord(node) } : { ...row.gen, ...pickedOf(node) };
  return row;
}

/**
 * The Add: an empty row under any row (or at the top), with the next free key. It
 * is `planAdd` with the key chosen and the write named, so a caller needs only the
 * host.
 *
 * @param {object} args
 * @param {{uuid: string}} args.host
 * @param {ReadonlyArray<UnitRowSource>} args.rows
 * @param {string} [args.parentKey] blank for the top of the chart
 * @param {{label?: string, kind?: string, notes?: string}} [args.fields]
 * @param {(() => string) | null} [args.newKey]
 * @returns {{ok: boolean, reason?: "noRow"|"noKey"|"taken", ops: OrgOp[], key?: string, rows?: UnitRow[]}}
 */
export function planAddUnit({ host, rows, parentKey = "", fields = {}, newKey = null }) {
  const key = (newKey ?? keySource(copyRows(rows).map((r) => r.key)))();
  const plan = planAdd(rows, parentKey, key, fields);
  if (!plan.ok) return REFUSED(plan.reason);
  return { ok: true, ops: [{ op: "update", uuid: host.uuid, update: { "system.units": plan.rows } }], key, rows: plan.rows };
}

/**
 * The Delete of a row: the row and every row beneath it leave the host's list, and
 * their holders are named so the executor can take the groups away. A group nests
 * inside the group its parent row holds, so a row taken out alone would leave its
 * subtree's groups inside a deleted one. The plan writes the host's rows only; the
 * documents it names are the executor's to find and remove.
 *
 * @param {object} args
 * @param {{uuid: string}} args.host
 * @param {ReadonlyArray<UnitRowSource>} args.rows
 * @param {string} args.key the row to delete
 * @returns {{ok: boolean, reason?: "noRow", ops: OrgOp[], keys?: string[], holders?: string[], rows?: UnitRow[]}}
 */
export function planDelete({ host, rows, key }) {
  const list = copyRows(rows);
  if (!key || !list.some((r) => r.key === key)) return REFUSED("noRow");
  const gone = new Set(subtreeKeys(key, nodesOf(list)));
  const kept = list.filter((r) => !gone.has(r.key));
  const holders = list.flatMap((r) => (gone.has(r.key) && r.holderUuid ? [r.holderUuid] : []));
  return { ok: true, ops: [{ op: "update", uuid: host.uuid, update: { "system.units": kept } }], keys: [...gone], holders, rows: kept };
}

/**
 * The Unlist: one row leaves the host's chart and nothing is deleted. The rows directly beneath
 * it stay on the chart, lifted to the removed row's parent (or to the top where it had none), and
 * the rows beneath those keep their own parents, so the structure beneath a level is never taken
 * with it. The plan writes the host's rows only; no group, actor or roster is named.
 *
 * @param {object} [args]
 * @param {ReadonlyArray<UnitRowSource> | null} [args.rows] the host's rows
 * @param {string} [args.key] the row to remove
 * @returns {{ok: boolean, reason?: "noRow", removed?: {key: string, label: string}, under?: {key: string, label: string}|null, lifted?: {key: string, label: string}[], kept?: UnitRow[]}} `under` is the row the lifted rows now stand beneath, null for the top; `kept` is the host's rows after the removal
 */
export function planUnlist({ rows = null, key = "" } = {}) {
  const list = copyRows(rows);
  const row = list.find((r) => r.key === key);
  if (!key || !row) return { ok: false, reason: "noRow" };
  const parent = list.find((r) => r.key === row.parentKey) ?? null;
  /**
   * @param {UnitRow} r
   * @returns {{key: string, label: string}}
   */
  const named = (r) => ({ key: r.key, label: r.label ?? "" });
  const lifted = list.filter((r) => r.parentKey === key);
  const liftedKeys = new Set(lifted.map((r) => r.key));
  // The removed row's own template record passes to each lifted row that has none of its own, so the
  // Roll, the Make and the recipe tool still find the family the lifted rows were rolled from.
  const carried = row.gen?.template ? { template: row.gen.template, ...(row.gen.variant ? { variant: row.gen.variant } : {}) } : null;
  /**
   * @param {UnitRow} r
   * @returns {UnitRow}
   */
  const lift = (r) => ({ ...r, parentKey: parent?.key ?? "", ...(carried && !r.gen?.template ? { gen: { ...r.gen, ...carried } } : {}) });
  const kept = list.filter((r) => r.key !== key).map((r) => (liftedKeys.has(r.key) ? lift(r) : r));
  return { ok: true, removed: named(row), under: parent ? named(parent) : null, lifted: lifted.map(named), kept };
}

/**
 * The Edit: a filled row changed by hand. Its label, note, kind or visibility go
 * to the host's row; a stack's count or prototype, and the officer, go to the
 * unit's group. A change to a stack, or to the officer, while bodies of the unit
 * stand on a map is a warning and no refusal: those bodies keep the figures they
 * went out with until they are recalled. A row no stack or officer change reaches
 * (empty) refuses only what needs a group.
 *
 * @param {object} args
 * @param {{uuid: string, kind?: string, leaderUuid?: string}} args.host `kind` and `leaderUuid` are a faction's, read only to clear its leader with the officer
 * @param {ReadonlyArray<UnitRowSource>} args.rows
 * @param {string} args.key the row
 * @param {EditFields} [args.fields]
 * @param {{stack: string, count?: number | string, prototype?: string, thrown?: number[]}[]} [args.stacks] `thrown` is the dice a count was thrown from: the stack's count is then a rolled one, and `setStack` records `gen.rolled` and `gen.thrown` with it
 * @param {EditOfficer | null} [args.officer] `level` is the officer's command level: a whole number is written as it is, a null (and any Clear) writes `employerLevel`, and an absent one leaves the group's level as it was; `leaderIfBlank` also makes the officer a faction host's leader, on a top row and only while the host's leader is blank; a leader already set is never replaced
 * @param {boolean} [args.onMap] a body of the row's group stands on a map
 * @param {string} [args.currentOfficer] the uuid of the row's group's officer now; a blank `officer.officer` clears it, and where it is the faction host's `leaderUuid` the same host write clears that too
 * @param {number | string} [args.employerLevel] the level of whoever leads the row's group with no officer (its billed root's employer), zero where it has none
 * @returns {{ok: boolean, reason?: "noRow"|"empty", ops: RollOp[], warnings?: string[]}}
 */
export function planEdit({ host, rows, key, fields = {}, stacks = [], officer = null, onMap = false, currentOfficer, employerLevel }) {
  const list = copyRows(rows);
  const row = list.find((r) => r.key === key);
  if (!row) return REFUSED("noRow");
  if (!row.holderUuid && (stacks.length || officer)) return REFUSED("empty");
  /** @type {RollOp[]} */
  const ops = [];
  const changes = rowChanges(row, fields);
  /** @type {Record<string, unknown>} */
  const hostUpdate = {};
  if (Object.keys(changes).length) hostUpdate["system.units"] = list.map((r) => (r.key === key ? { ...r, ...changes } : r));
  const leader = leaderWrite(host, row, officer, currentOfficer);
  if (leader !== null) hostUpdate["system.leaderUuid"] = leader;
  if (Object.keys(hostUpdate).length) ops.push({ op: "update", uuid: host.uuid, update: hostUpdate });
  const group = row.holderUuid ?? "";
  ops.push(...stackWrites(group, stacks));
  if (officer) ops.push(officerWrite(group, officer, employerLevel));
  const warnings = onMap && (stacks.length || officer) ? ["onMap"] : [];
  return { ok: true, ops, warnings };
}

/**
 * The `setStack` op of each stack an Edit changes.
 * @param {string} group
 * @param {{stack: string, count?: number | string, prototype?: string, thrown?: number[]}[]} stacks
 * @returns {SetStackOp[]}
 */
function stackWrites(group, stacks) {
  return stacks.map((s) => {
    /** @type {SetStackOp} */
    const change = { op: "setStack", group, stack: s.stack };
    if (s.count !== undefined) change.count = Math.max(0, Math.floor(Number(s.count)) || 0);
    if (s.prototype !== undefined) change.prototype = s.prototype;
    if (Array.isArray(s.thrown)) change.thrown = s.thrown.filter((d) => Number.isInteger(d));
    return change;
  });
}

/**
 * @typedef {object} EditFields  The row's own fields an Edit sets.
 * @property {string} [label]
 * @property {string} [notes]
 * @property {string} [kind]
 * @property {boolean} [hidden]
 * @property {Record<string, unknown>} [gen]  a patch of the row's own record: a blank value removes the key
 */

/** @typedef {{officer: string, moraleBonus?: number | null, level?: number | null, leaderIfBlank?: boolean}} EditOfficer */

/** The row fields an Edit may set. */
const EDIT_FIELDS = /** @type {const} */ (["label", "notes", "kind", "hidden"]);

/**
 * What an Edit changes on the row itself: each field that differs, and the `gen` patch applied.
 * @param {UnitRow} row
 * @param {EditFields} fields
 * @returns {Record<string, unknown>}
 */
function rowChanges(row, fields) {
  /** @type {Record<string, unknown>} */
  const changes = {};
  for (const f of EDIT_FIELDS) if (f in fields && fields[f] !== row[f]) changes[f] = fields[f];
  if (fields.gen) {
    /** @type {UnitGen} */
    const next = { ...row.gen };
    for (const [k, v] of Object.entries(fields.gen)) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the patch names the key of the row's own record to drop
      if (v === "" || v === null || v === undefined) delete next[k];
      else next[k] = v;
    }
    if (JSON.stringify(next) !== JSON.stringify(row.gen ?? {})) changes["gen"] = next;
  }
  return changes;
}

/**
 * The faction host's `leaderUuid` write an officer change brings, or null for none: blank where the
 * cleared officer was the leader, the officer where it is made leader of a top row with no leader.
 * @param {{kind?: string, leaderUuid?: string}} host
 * @param {UnitRow} row
 * @param {EditOfficer | null} officer
 * @param {string} [currentOfficer]
 * @returns {string | null}
 */
function leaderWrite(host, row, officer, currentOfficer = "") {
  if (!officer || host.kind !== "faction") return null;
  if (!officer.officer) return currentOfficer && host.leaderUuid === currentOfficer ? "" : null;
  return officer.leaderIfBlank && !row.parentKey && !host.leaderUuid ? officer.officer : null;
}

/**
 * The `setOfficer` op of an Edit.
 * @param {string} group
 * @param {EditOfficer} officer
 * @param {number | string} [employerLevel]
 * @returns {SetOfficerOp}
 */
function officerWrite(group, officer, employerLevel = 0) {
  /** @type {SetOfficerOp} */
  const change = { op: "setOfficer", group, officer: officer.officer, moraleBonus: officer.officer ? officer.moraleBonus ?? null : null };
  const level = !officer.officer || officer.level === null ? Math.max(0, Math.floor(Number(employerLevel) || 0)) : officer.level;
  if (typeof level === "number" && Number.isInteger(level)) change.level = level;
  return change;
}

/**
 * Is Start chart offered on a plain group's sheet? The group hosts no rows, is listed on no chart
 * and holds a stack, the seat owns it, and either the one stack stays where it is or the seat may
 * create the groups the stacks move to.
 * @param {{rows?: UnitRowSource[], onChart?: boolean, stacks?: number, owns?: boolean, canCreate?: boolean}} [facts]
 * @returns {boolean}
 */
export const startChartOffered = ({ rows = [], onChart = false, stacks = 0, owns = false, canCreate = false } = {}) => owns && !rows.length && !onChart && stacks > 0 && (stacks === 1 || canCreate);

/**
 * The Start chart: a plain group's stacks become the rows of a chart it hosts. The group's own row
 * stands on top and holds the group. A single stack stays where it is and makes no row of its own;
 * with more, each stack gets a row beneath the top, blank in kind and holder, for the group the
 * executor makes to take that stack (`withHolder` names it afterwards).
 *
 * @param {object} [args]
 * @param {string} [args.hostUuid] the group that hosts the chart
 * @param {string} [args.hostName] the label of the top row
 * @param {UnitRowSource[]} [args.rows] the host's rows now: any refuses
 * @param {{key: string, label: string}[]} [args.stacks] the host's stacks, in order
 * @param {boolean} [args.onChart] a chart already lists the host: refuses
 * @param {(() => string) | null} [args.newKey] row keys, one per call
 * @returns {{ok: boolean, reason?: "noStart", single?: boolean, top?: string, parts?: {stackKey: string, key: string, label: string}[], rows?: UnitRow[]}}
 */
export function planStartChart({ hostUuid = "", hostName = "", rows = [], stacks = [], onChart = false, newKey = null } = {}) {
  if (!hostUuid || rows.length || onChart || !stacks.length) return { ok: false, reason: "noStart" };
  const fresh = newKey ?? keySource([]);
  const top = blankRow(fresh(), { label: hostName, holderUuid: hostUuid });
  const parts = stacks.length === 1 ? [] : stacks.map((s) => ({ stackKey: s.key, key: fresh(), label: s.label }));
  const list = [top, ...parts.map((p) => blankRow(p.key, { parentKey: top.key, label: p.label }))];
  return { ok: true, single: !parts.length, top: top.key, parts, rows: list };
}

/**
 * The create data of the group that takes one stack of a started chart: it stands where the host
 * does (its ownership and folder) and carries the host's unit figures, and none of what makes a
 * group one unit with the host's own: no employer, officer or parent, since the executor nests it.
 * @param {object} args
 * @param {string} args.name
 * @param {Record<string, number> | null} [args.ownership] the host's ownership map
 * @param {string} [args.folder] the host's folder id
 * @param {{category?: string, morale?: number, loyalty?: number|null, troopType?: string}} [args.unit] the host's `system.unit`
 * @returns {{name: string, ownership?: Record<string, number>, folder?: string, system: {unit: Record<string, unknown>}}} an actor's create data less its `type`
 */
export function startChildData({ name, ownership = {}, folder = "", unit = {} }) {
  /** @type {Record<string, unknown>} */
  const fields = { category: unit.category, morale: unit.morale, troopType: unit.troopType };
  if (unit.loyalty != null) fields["loyalty"] = unit.loyalty;
  return {
    name,
    ...(ownership && Object.keys(ownership).length ? { ownership: structuredClone(ownership) } : {}),
    ...(folder ? { folder } : {}),
    system: { unit: Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) },
  };
}

/**
 * What Undo of a Start chart does to the host's rows. A part's row is dropped where its group is
 * gone or may be deleted (`drop`) and no row stands beneath it; a row a hand added beneath keeps
 * the part, and its group with it. The top row is dropped once nothing stands beneath it.
 * @param {object} [args]
 * @param {ReadonlyArray<UnitRowSource>} [args.rows] the host's rows now
 * @param {string} [args.top] the key of the top row
 * @param {{key: string, drop: boolean}[]} [args.parts] the rows the Start made for stacks
 * @returns {{rows: UnitRow[], dropped: string[], topDropped: boolean}} `dropped` are the part rows removed
 */
export function planUndoStart({ rows = [], top = "", parts = [] } = {}) {
  const list = copyRows(rows);
  /**
   * @param {string} key
   * @returns {boolean}
   */
  const hasChildren = (key) => list.some((r) => r.parentKey === key);
  const dropped = parts.filter((p) => p.drop && list.some((r) => r.key === p.key) && !hasChildren(p.key)).map((p) => p.key);
  const after = list.filter((r) => !dropped.includes(r.key));
  const topDropped = after.some((r) => r.key === top) && !after.some((r) => r.parentKey === top);
  return { rows: topDropped ? after.filter((r) => r.key !== top) : after, dropped, topDropped };
}
