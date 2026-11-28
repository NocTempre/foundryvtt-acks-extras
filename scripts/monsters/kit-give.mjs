/* global game, foundry, fromUuid, Actor, CONST, Roll */
/**
 * Giving a kit to the bodies of a group, and taking it off. A kit is a core
 * bundle (`kit-logic.mjs`); what it gives is three kinds of content, each
 * undone by taking the kit off and nothing else: its items, the stat changes
 * its row writes, and the ability items among its rows.
 *
 * A stack's kit lands on the stack's own base actor, the one every body copies.
 * A base other stacks or the library share is never written: the first kit
 * copies it into a base of this stack alone (`flags.acks-extras.kitBase`) and
 * the stack points there. The kit's items are created stamped with the kit
 * (`GIVEN_FLAG`) and their ids, and the stat paths with the values they held,
 * are recorded on the stack (`stack.kit`, with the base it was laid on), so a
 * take-off removes exactly those; a record whose base the stack no longer stands
 * on is not a kit the stack wears (`heldKit`).
 * One body's own kit is a record on its stack: its delta adds the kit's items,
 * hides the stack kit's with tombstones (laid again whenever the stack's kit
 * changes) and carries the stat changes, and no stack is split. A stack with bodies on the map takes no kit until recalled.
 */
import { MODULE_ID } from "./constants.mjs";
import { ensureBaseActor, materializeMember, patchMember, patchStack, setStackPrototype } from "../lib/group.mjs";
import { goodsOfBundle } from "../lib/bundles.mjs";
import { bundleRows } from "../lib/bundles-logic.mjs";
import { libraryItems, whenReady } from "../lib/library.mjs";
import { unset } from "../lib/util.mjs";
import { GIVEN_FLAG, KIT_BASE_FLAG, factsOf, heldKit, hideStackKit, kindCounts, kitOf, pickAt, reach, statPlan, suitReading } from "./kit-logic.mjs";

/** Every kit the world and the library hold: bundles with the kit flag, one per cookbook id, the world's copy first. */
export async function kitBundles() {
  await whenReady();
  const found = new Map();
  for (const item of [...(game.items ?? []), ...libraryItems()]) {
    if (!kitOf(item)) continue;
    const key = item.flags?.[MODULE_ID]?.cookbook?.id || item.uuid;
    if (!found.has(key)) found.set(key, item);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The generation record a stack's creature carries, or null. */
const generatedOf = (stack) => stack?.template?.snapshot?.flags?.[MODULE_ID]?.generated ?? null;

/** What a stack's creature is, as the kits' suits list it. */
export const stackFacts = (stack) => factsOf(generatedOf(stack));

/**
 * The armour class and melee damage modifier a creature stands at as its own, for a leader's kit to be
 * worked out from: where a troop kit already worked them out they are the leader's own figures kept in
 * `extras.derived.kit`, else the creature's fields.
 */
function currentOf(source) {
  const derived = foundry.utils.getProperty(source, `flags.${MODULE_ID}.extras.derived.kit`);
  return {
    ac: derived?.leaderAc ?? foundry.utils.getProperty(source, "system.ac.value"),
    melee: derived?.damage?.leaderDamage ?? foundry.utils.getProperty(source, "system.damage.mod.melee"),
  };
}

/** How a bundle reads against a stack: `suitReading` of its suits and the stack's facts. */
export const suitingOf = (bundle, stack) => suitReading(kitOf(bundle)?.suits, stackFacts(stack));

/** The leader cell of the creature's family for this kit, its `extras.kit`, or null. */
async function cellKitOf(stack, kit) {
  const generated = generatedOf(stack);
  const choices = generated?.choices ?? {};
  if (!generated?.templateUuid || !choices.variant || !choices.role || !kit?.stat?.troop) return null;
  const family = await fromUuid(generated.templateUuid).catch(() => null);
  const key = `${choices.variant}|${choices.role}|${kit.stat.troop}`;
  const cell = (family?.system?.cells ?? []).find((c) => c.key === key);
  return cell?.flags?.[MODULE_ID]?.extras?.kit ?? null;
}

/** Goods of a bundle with each item stamped with the kit it came from. */
async function stampedGoods(bundle, scope) {
  const { goods, missing } = await goodsOfBundle(bundle);
  const stamp = { ref: bundle.uuid, scope };
  return { missing, goods: goods.map((g) => ({ ...g, flags: { ...(g.flags ?? {}), [MODULE_ID]: { ...(g.flags?.[MODULE_ID] ?? {}), [GIVEN_FLAG]: stamp } } })) };
}

/** What a stack's own base is marked with: the group and the key the stack stands under now. */
const ownMark = (group, stackKey) => `${group.uuid}#${stackKey}`;

/**
 * Whether a base is the one actor of this stack alone. It carries the mark of the stack it was
 * made for; a stack moved to another group stands under a new key and so no longer matches its
 * own mark, and is still the base's only user once the stack the mark names is gone. Where that
 * stack still points at the base (a duplicated group shares it) the base is not this stack's.
 */
async function ownsBase(base, group, stackKey) {
  const mark = base?.flags?.[MODULE_ID]?.[KIT_BASE_FLAG];
  if (!mark) return false;
  if (mark === ownMark(group, stackKey)) return true;
  const [groupUuid, key] = String(mark).split("#");
  const there = groupUuid ? await fromUuid(groupUuid).catch(() => null) : null;
  return !(there?.system?.stacks ?? []).some((s) => s.key === key && s.template?.uuid === base.uuid);
}

/**
 * The base actor of one stack's own: this stack's copy, made once from the base it had. The copy
 * keeps the base's organisation prototype mark, so the chart still reads the stack's troop; the
 * mark of its own (`KIT_BASE_FLAG`) is what keeps the generator from handing the copy to another
 * stack. Null where it cannot be made.
 */
async function privateBase(group, stackKey) {
  const own = ownMark(group, stackKey);
  const base = await ensureBaseActor(group, stackKey);
  if (!base) return null;
  if (await ownsBase(base, group, stackKey)) {
    if (base.flags[MODULE_ID][KIT_BASE_FLAG] !== own) await base.update({ [`flags.${MODULE_ID}.${KIT_BASE_FLAG}`]: own });
    return base;
  }
  const data = base.toObject();
  delete data._id;
  const flags = (data.flags[MODULE_ID] ??= {});
  flags[KIT_BASE_FLAG] = own;
  flags.templateFor = group.uuid;
  data.ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE };
  foundry.utils.setProperty(data, "prototypeToken.actorLink", false);
  const copy = await Actor.implementation.create(data);
  if (!copy) return null;
  await patchStack(group, stackKey, (s) => (s.template.uuid = copy.uuid));
  return copy;
}

/** A refusal for a seat that may not write the group. */
const refused = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/**
 * Take the kit off one stack: its items deleted by the ids recorded, its stat paths put back to what
 * they held, the record cleared. Bodies with a kit of their own keep it.
 * @returns {Promise<{ok: boolean, reason?: string, name?: string}>}
 */
export async function takeOffStack(group, stackKey) {
  const stack = group.system.stackOf(stackKey);
  const given = heldKit(stack);
  if (!given) return refused("none");
  if (!group.isOwner) return refused("notOwner");
  if (stack.roster.some((m) => m.state === "deployed")) return refused("out");
  const base = stack.template?.uuid ? await fromUuid(stack.template.uuid).catch(() => null) : null;
  if (base?.documentName === "Actor" && (await ownsBase(base, group, stackKey))) {
    const held = (given.itemIds ?? []).filter((id) => base.items.has(id));
    if (held.length) await base.deleteEmbeddedDocuments("Item", held);
    const update = { ...(given.prior?.values ?? {}), [`flags.${MODULE_ID}.${KIT_BASE_FLAG}`]: ownMark(group, stackKey) };
    const extras = `flags.${MODULE_ID}.extras`;
    update[`${extras}.kit`] = given.prior?.extrasKit ? foundry.data.operators.ForcedReplacement.create(given.prior.extrasKit) : unset();
    update[`${extras}.derived.kit`] = given.prior?.derivedKit ? foundry.data.operators.ForcedReplacement.create(given.prior.derivedKit) : unset();
    await base.update(update);
    await setStackPrototype(group, stackKey, base);
  }
  await patchStack(group, stackKey, (s) => {
    s.kit = {};
    for (const m of s.roster ?? []) hideStackKit(m, []);
  });
  return { ok: true, name: given.name };
}

/**
 * Give a kit to one stack: every body of it wears the kit from now on. A kit the stack already has is
 * taken off first. A kit that does not suit is given and the record marks it (`off`).
 * @param {Actor} group
 * @param {string} stackKey
 * @param {Item} bundle the kit
 * @param {{by?: "hand"|"roll"}} [opts] who chose it: a draw's kit is not left alone by a later draw only where a hand gave it
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, missing?: string[], off?: boolean}>}
 */
export async function giveToStack(group, stackKey, bundle, { by = "hand" } = {}) {
  const kit = kitOf(bundle);
  let stack = group.system.stackOf(stackKey);
  if (!kit || !stack) return refused("gone");
  if (!group.isOwner) return refused("notOwner");
  const skip = reach([stack], { scope: "stack", stackKey })[0].reason;
  if (skip) return refused(skip);
  if (heldKit(stack)) await takeOffStack(group, stackKey);
  const base = await privateBase(group, stackKey);
  if (!base) return refused("noBase");
  stack = group.system.stackOf(stackKey);
  const facts = stackFacts(stack);
  const { goods, missing } = await stampedGoods(bundle, "stack");
  const created = goods.length ? await base.createEmbeddedDocuments("Item", goods) : [];

  const plan = statPlan(kit.stat, {
    role: facts.role,
    cellKit: await cellKitOf(stack, kit),
    current: currentOf(base.toObject()),
  });
  const paths = Object.keys(plan.writes);
  const source = base.toObject();
  const extras = `flags.${MODULE_ID}.extras`;
  const prior = {
    values: Object.fromEntries(paths.map((p) => [p, foundry.utils.getProperty(source, p)])),
    extrasKit: source.flags?.[MODULE_ID]?.extras?.kit ?? null,
    derivedKit: source.flags?.[MODULE_ID]?.extras?.derived?.kit ?? null,
  };
  if (paths.length) {
    const update = { ...plan.writes, [`${extras}.kit`]: foundry.data.operators.ForcedReplacement.create({ ...plan.extrasKit, ref: bundle.uuid }) };
    if (plan.derived) update[`${extras}.derived.kit`] = foundry.data.operators.ForcedReplacement.create(plan.derived);
    await base.update(update);
  }
  await setStackPrototype(group, stackKey, base);
  const off = !suitReading(kit.suits, facts).suits;
  const itemIds = created.map((i) => i.id);
  await patchStack(group, stackKey, (s) => {
    s.kit = { ref: bundle.uuid, name: bundle.name, by, off, cite: kit.cite ?? "", base: base.uuid, itemIds, paths, prior };
    // A body with a kit of its own hides the stack kit's items, the new ones included.
    for (const m of s.roster ?? []) hideStackKit(m, itemIds);
  });
  return { ok: true, name: bundle.name, missing, off };
}

/** Take a body's own kit off: its stamped items, the tombstones it laid over the stack's kit, its stat paths. */
function clearBodyKit(delta, own) {
  const out = foundry.utils.deepClone(delta ?? {});
  const hidden = new Set(own.removed ?? []);
  if (Array.isArray(out.items)) {
    out.items = out.items.filter((i) => !(i?.flags?.[MODULE_ID]?.[GIVEN_FLAG]?.scope === "body" && i.flags[MODULE_ID][GIVEN_FLAG].ref === own.ref) && !(i?._tombstone && hidden.has(i._id)));
    if (!out.items.length) delete out.items;
  }
  for (const path of own.paths ?? []) foundry.utils.deleteProperty(out, path);
  foundry.utils.deleteProperty(out, `flags.${MODULE_ID}.extras.kit`);
  return out;
}

/**
 * Take one body's own kit off: its delta is put back to what it was and the record cleared.
 * @returns {Promise<{ok: boolean, reason?: string, name?: string}>}
 */
export async function takeOffBody(group, stackKey, memberKey) {
  const stack = group.system.stackOf(stackKey);
  const member = stack?.roster.find((m) => m.key === memberKey);
  if (!member?.kit?.ref) return refused("none");
  if (!group.isOwner) return refused("notOwner");
  if (member.state === "deployed") return refused("out");
  await patchMember(group, stackKey, memberKey, (m) => {
    m.delta = clearBodyKit(m.delta, member.kit);
    m.kit = {};
  });
  return { ok: true, name: member.kit.name };
}

/**
 * Give a kit to one body of a stack, recorded on its stack: the body's own copy of the kit's items,
 * a tombstone over each item of the stack's kit, and the stat changes, all in its delta. With no
 * `memberKey` one pristine body becomes a recorded one first.
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, member?: string, missing?: string[], off?: boolean}>}
 */
export async function giveToBody(group, stackKey, memberKey, bundle, { by = "hand" } = {}) {
  const kit = kitOf(bundle);
  const stack = group.system.stackOf(stackKey);
  if (!kit || !stack) return refused("gone");
  if (!group.isOwner) return refused("notOwner");
  const skip = reach([stack], { scope: "stack", stackKey })[0].reason;
  if (skip) return refused(skip);
  let member = memberKey ? stack.roster.find((m) => m.key === memberKey) : await materializeMember(group, stackKey);
  if (!member) return refused("noBody");
  if (member.state !== "materialized") return refused("out");
  if (member.kit?.ref) await takeOffBody(group, stackKey, member.key);
  member = group.system.stackOf(stackKey).roster.find((m) => m.key === member.key);

  const facts = stackFacts(stack);
  const { goods, missing } = await stampedGoods(bundle, "body");
  const items = goods.map((g) => ({ ...g, _id: foundry.utils.randomID() }));
  const base = stack.template?.snapshot ?? {};
  const plan = statPlan(kit.stat, {
    role: facts.role,
    cellKit: await cellKitOf(stack, kit),
    current: currentOf(base),
  });
  const delta = foundry.utils.deepClone(member.delta ?? {});
  const hidden = (heldKit(stack)?.itemIds ?? []).filter((id) => !(delta.items ?? []).some((i) => i?._id === id && i._tombstone));
  delta.items = [...(delta.items ?? []), ...items, ...hidden.map((id) => ({ _id: id, _tombstone: true }))];
  for (const [path, value] of Object.entries(plan.writes)) foundry.utils.setProperty(delta, path, value);
  const paths = Object.keys(plan.writes);
  if (paths.length) {
    foundry.utils.setProperty(delta, `flags.${MODULE_ID}.extras.kit`, { ...plan.extrasKit, ref: bundle.uuid });
    if (plan.derived) foundry.utils.setProperty(delta, `flags.${MODULE_ID}.extras.derived.kit`, plan.derived);
  }
  const off = !suitReading(kit.suits, facts).suits;
  await patchMember(group, stackKey, member.key, (m) => {
    m.delta = delta;
    m.kit = { ref: bundle.uuid, name: bundle.name, by, off, cite: kit.cite ?? "", paths, removed: hidden };
  });
  return { ok: true, name: bundle.name, member: member.key, missing, off };
}

/**
 * Give one kit at a scope: every stack of the group a kit is given to (a stack that does not suit
 * takes it marked), a stack, or a body.
 * @returns {Promise<{stack: string, label: string, result: object}[]>}
 */
export async function giveKit(group, bundle, { scope, stackKey, memberKey = null, by = "hand" }) {
  const stacks = group.system.stacks;
  const out = [];
  if (scope === "body") {
    const stack = group.system.stackOf(stackKey);
    out.push({ stack: stackKey, label: stack?.template?.label ?? "", result: await giveToBody(group, stackKey, memberKey, bundle, { by }) });
    return out;
  }
  for (const { stack, kind, reason } of reach(stacks, { scope, stackKey })) {
    const suited = scope === "group" ? suitingOf(bundle, stack).suits : true;
    if (kind === "skip") out.push({ stack: stack.key, label: stack.template?.label ?? "", result: refused(reason) });
    else if (suited) out.push({ stack: stack.key, label: stack.template?.label ?? "", result: await giveToStack(group, stack.key, bundle, { by }) });
  }
  return out;
}

/**
 * Take the kit off at a scope: every stack that holds one, a stack, or a body.
 * @returns {Promise<{stack: string, label: string, result: object}[]>}
 */
export async function takeKitOff(group, { scope, stackKey, memberKey = null }) {
  if (scope === "body") return [{ stack: stackKey, label: "", result: await takeOffBody(group, stackKey, memberKey) }];
  const out = [];
  for (const { stack, kind } of reach(group.system.stacks, { scope, stackKey })) {
    if (kind === "take" && heldKit(stack)) out.push({ stack: stack.key, label: stack.template?.label ?? "", result: await takeOffStack(group, stack.key) });
  }
  return out;
}

/** A die of `1..n` thrown on the system's dice, so the roll is on the table's own dice and its rigs. */
async function dieOf(n) {
  return n <= 1 ? 1 : (await new Roll(`1d${n}`).evaluate()).total;
}

/**
 * Draw a kit at random for every stack (or the one body) the scope reaches, each from the kits that
 * suit it, each as likely as the next. A stack a hand gave a kit to is left alone while `leaveHand`
 * holds; a stack no kit suits is left as it is.
 * @returns {Promise<{stack: string, label: string, state: "given"|"hand"|"none"|"skipped", result?: object}[]>}
 */
export async function drawKits(group, { scope, stackKey, memberKey = null, leaveHand = true, kits = null }) {
  const library = kits ?? (await kitBundles());
  const out = [];
  for (const { stack, kind, reason } of reach(group.system.stacks, { scope, stackKey })) {
    const label = stack.template?.label ?? "";
    if (kind === "skip") {
      out.push({ stack: stack.key, label, state: "skipped", result: refused(reason) });
      continue;
    }
    const held = scope === "body" ? stack.roster.find((m) => m.key === memberKey)?.kit : heldKit(stack);
    if (leaveHand && held?.by === "hand") {
      out.push({ stack: stack.key, label, state: "hand" });
      continue;
    }
    const suiting = library.filter((b) => suitingOf(b, stack).suits);
    const chosen = pickAt(suiting, await dieOf(suiting.length));
    if (!chosen) {
      out.push({ stack: stack.key, label, state: "none" });
      continue;
    }
    const result = scope === "body" ? await giveToBody(group, stack.key, memberKey, chosen, { by: "roll" }) : await giveToStack(group, stack.key, chosen, { by: "roll" });
    out.push({ stack: stack.key, label, state: "given", result });
  }
  return out;
}

/** What a kit holds, from its rows: the count and the kinds, for the tooltip that says where the figure comes from. */
export function holdsOf(bundle) {
  const rows = bundleRows(bundle);
  return { count: rows.reduce((n, r) => n + r.count, 0), kinds: kindCounts(rows) };
}
