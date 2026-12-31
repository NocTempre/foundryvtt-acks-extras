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
 * changes) and carries the stat changes, and no stack is split. A stack with bodies on the map takes no kit until recalled, and a stack whose
 * creature this seat may not write (`baseHeld`) is held and written nowhere.
 *
 * A human troop kit (it names its stored row, `kit.row`) is given with its armour and one weapon equipped
 * (`equipGoods`), records the row on the stack's kit, and sets `gen.mount` where it names a creature the library
 * holds; take-off restores the stack's earlier mount.
 *
 * A group's officer wears a kit of its own, things only: its items are created on the officer's actor and
 * recorded there (`OFFICER_FLAG`), and no stat changes. It is dressed as the officer is (`officerFacts`),
 * not as a stack is.
 */
import { MODULE_ID } from "./constants.mjs";
import { applyStackPrototype, materializeMember, patchMember, resolveBaseActor } from "../lib/group.mjs";
import { goodsOfBundle } from "../lib/bundles.mjs";
import { bundleRows } from "../lib/bundles-logic.mjs";
import { byCookbookIdAsync, libraryDocsWhere } from "../lib/library.mjs";
import { familyOf } from "../lib/play-lookups.mjs";
import { orgHostOf } from "../lib/org.mjs";
import { docOf, unset } from "../lib/util.mjs";
import { variantOptionOf } from "../lib/template-logic.mjs";
import { protoKey } from "./organisation-logic.mjs";
import { mintPrototype } from "./organisation-run.mjs";
import { GIVEN_FLAG, KIT_BASE_FLAG, OFFICER_FLAG, equipGoods, factsOf, heldKit, heldOfficerKit, hideStackKit, isKitRow, kindCounts, kitGroups, kitOf, officerCandidates, officerFactsOf, pickAt, reach, stackLabel, statPlan, suitReading } from "./kit-logic.mjs";

/** @typedef {import("../lib/library.mjs").LibraryDoc} LibraryDoc */

/** Every kit the world and the library hold: bundles with the kit flag, one per cookbook id, the world's copy first. */
export async function kitBundles() {
  const found = new Map();
  for (const item of await libraryDocsWhere("Item", isKitRow)) {
    const key = item.flags?.[MODULE_ID]?.cookbook?.id || item.uuid;
    if (!found.has(key)) found.set(key, item);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The generation record a stack's creature carries, or null. */
const generatedOf = (stack) => stack?.template?.snapshot?.flags?.[MODULE_ID]?.generated ?? null;

/** What a stack's creature is, as the kits' suits list it. */
export const stackFacts = (stack) => factsOf(generatedOf(stack), stack?.service);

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

/**
 * The ids of the items a take-off deletes: those the give recorded, and any carrying the same kit's stamp,
 * as a row divided after the give does under a new id.
 * @param {unknown} holder the actor the kit was given to
 * @param {unknown} given its kit record
 * @param {"stack"|"officer"} scope the stamp's scope
 * @returns {string[]}
 */
function givenItemIds(holder, given, scope) {
  if (!(holder instanceof Actor) || !given || typeof given !== "object") return [];
  const ref = "ref" in given ? given.ref : undefined;
  const recorded = "itemIds" in given && Array.isArray(given.itemIds) ? given.itemIds : [];
  return holder.items
    .filter((i) => {
      const stamp = i.getFlag(MODULE_ID, GIVEN_FLAG);
      return recorded.includes(i.id) || (stamp?.scope === scope && stamp.ref === ref);
    })
    .map((i) => i.id);
}

/** Goods of a bundle with each item stamped with the kit it came from. */
async function stampedGoods(bundle, scope) {
  const { goods, missing } = await goodsOfBundle(bundle);
  const stamp = { ref: bundle.uuid, scope };
  return { missing, goods: goods.map((g) => ({ ...g, flags: { ...g.flags, [MODULE_ID]: { ...g.flags?.[MODULE_ID], [GIVEN_FLAG]: stamp } } })) };
}

/**
 * What a kit's mount id stands for in the library: the creature of that cookbook id or uuid, or, for an
 * entry the import folds into a family, the family template and its variant option. Null where it holds neither.
 * @param {string | undefined} id
 * @returns {Promise<{creature?: LibraryDoc, family?: LibraryDoc, variant?: string, name: string, familyId?: string} | null>}
 */
export async function creatureSource(id) {
  if (!id) return null;
  const creature = (await byCookbookIdAsync("Actor", id)) ?? (id.includes("Actor.") ? /** @type {LibraryDoc | null} */ (await fromUuid(id).catch(() => null)) : null);
  if (creature?.uuid) return { creature, name: creature.name ?? "" };
  const folded = await familyOf(id);
  const family = folded ? await byCookbookIdAsync("Actor", folded.family) : null;
  const option = family ? variantOptionOf(family, folded.variant) : null;
  return option ? { family, variant: folded.variant, name: option.nameLabel ?? option.label ?? "", familyId: folded.family } : null;
}

/**
 * The name of the creature a kit's mount id stands for, "" where the library holds none. It makes nothing.
 * @param {string | undefined} id
 * @returns {Promise<string>}
 */
export const mountLabel = async (id) => (await creatureSource(id))?.name ?? "";

/**
 * The mount a kit names, as a stack records it (`gen.mount`): one creature to each body, or null where the kit
 * names none or the library holds none. A variant of a family is made from its template once and shared by
 * every stack that rides it, marked as the group generator marks its own, so a Delete cleans it up.
 * @param {string | undefined} id
 * @returns {Promise<{uuid: string, label: string, perBody: number} | null>}
 */
async function mountOf(id) {
  const found = await creatureSource(id);
  if (!found) return null;
  if (found.creature) return { uuid: found.creature.uuid, label: found.name, perBody: 1 };
  // A seat that may not create an actor rides only a creature already made.
  const spec = { kind: "cell", variant: found.variant, family: found.familyId };
  const made = /** @type {{actor: Actor.Stored} | null} */ (await mintPrototype(/** @type {Actor} */ (found.family), spec, protoKey(spec), { mayMake: game.user.can("ACTOR_CREATE") }));
  return made ? { uuid: made.actor.uuid, label: made.actor.name, perBody: 1 } : null;
}

/** What a stack's own base is marked with: the group and the key the stack stands under now. */
const ownMark = (group, stackKey) => `${group.uuid}#${stackKey}`;

/**
 * Whether a base is the one actor of this stack alone. It carries the mark of the stack it was
 * made for; a stack moved to another group stands under a new key and so no longer matches its
 * own mark, and is still the base's only user once the stack the mark names is gone. Where that
 * stack still points at the base (a duplicated group shares it) the base is not this stack's.
 */
async function ownsBase(base, ctx, stackKey) {
  const { group } = ctx;
  const mark = base?.flags?.[MODULE_ID]?.[KIT_BASE_FLAG];
  if (!mark) return false;
  if (mark === ownMark(group, stackKey)) return true;
  const [groupUuid, key] = String(mark).split("#", 2);
  // This group's own stacks are read from the draft, which holds what the batch has changed.
  const stacks = groupUuid === group.uuid ? ctx.stacks : ((groupUuid ? await fromUuid(groupUuid).catch(() => null) : null)?.system?.stacks ?? []);
  return stacks.every((s) => !(s.key === key && s.template?.uuid === base.uuid));
}

/**
 * One group's stacks as a draft (`stacks`, a plain copy edited in place), so a batch of kits
 * changes the group in one write: the stacks the batch touched (`touched`) and the fields that
 * write carries beyond them (`extra`). The creatures' own documents are written as they are reached.
 */
const draftOf = (group) => ({ group, stacks: group.system.toObject().stacks, touched: new Set(), extra: {} });

/** The draft's stack of a key, or null. */
const draftStack = (ctx, key) => ctx.stacks.find((s) => s.key === key) ?? null;

/**
 * Write a draft: the touched stacks go over a fresh read of the group's, so a stack the batch
 * never reached keeps whatever another write made meanwhile. A draft that touched nothing writes nothing.
 */
async function commit(ctx) {
  if (!ctx.touched.size) return;
  const drafted = new Map(ctx.stacks.map((s) => [s.key, s]));
  const stacks = ctx.group.system.toObject().stacks.map((s) => (ctx.touched.has(s.key) ? (drafted.get(s.key) ?? s) : s));
  await ctx.group.update({ "system.stacks": stacks, ...ctx.extra });
}

/** Run `work` on a group's draft and write the group once, also where `work` throws part-way. */
async function inDraft(group, work) {
  const ctx = draftOf(group);
  try {
    return await work(ctx);
  } finally {
    await commit(ctx);
  }
}

/**
 * The base actor of one stack's own: this stack's copy, made once from the base it had, or the
 * base itself where it was minted now for this stack. The copy
 * keeps the base's organisation prototype mark, so the chart still reads the stack's troop; the
 * mark of its own (`KIT_BASE_FLAG`) is what keeps the generator from handing the copy to another
 * stack. Null where it cannot be made.
 */
async function privateBase(ctx, stack) {
  const { group } = ctx;
  const stackKey = stack.key;
  const own = ownMark(group, stackKey);
  const { actor: base, minted } = await resolveBaseActor(group, stack.template);
  if (!base) return null;
  if (minted) stack.template.uuid = base.uuid;
  if (await ownsBase(base, ctx, stackKey)) {
    if (base.flags[MODULE_ID][KIT_BASE_FLAG] !== own) await base.update({ [`flags.${MODULE_ID}.${KIT_BASE_FLAG}`]: own });
    return base;
  }
  // A base minted just now from a snapshot that is no document's stands under this stack alone.
  if (minted && !base.flags?.[MODULE_ID]?.templateOf) {
    await base.update({ [`flags.${MODULE_ID}.${KIT_BASE_FLAG}`]: own });
    ctx.touched.add(stackKey);
    return base;
  }
  const data = base.toObject();
  delete data._id;
  const flags = (data.flags[MODULE_ID] ??= {});
  flags[KIT_BASE_FLAG] = own;
  flags.templateFor = group.uuid;
  // A copy a kit changes is no longer the document it was stamped from, so no stack standing on that document finds it.
  delete flags.templateOf;
  data.ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE };
  foundry.utils.setProperty(data, "prototypeToken.actorLink", false);
  const copy = await Actor.implementation.create(data);
  if (!copy) return null;
  stack.template.uuid = copy.uuid;
  ctx.touched.add(stackKey);
  return copy;
}

/**
 * Whether this seat may not write the creature a stack's kit lands on: the stack's own base is written
 * in place only by its owner, and a first kit that must mint or copy a base needs the right to create
 * an actor. A stack held so is left as it is.
 */
async function baseHeld(ctx, stack) {
  const uuid = stack.template?.uuid;
  const base = uuid ? await fromUuid(uuid).catch(() => null) : null;
  if (base?.documentName === "Actor" && !base.pack && (await ownsBase(base, ctx, stack.key))) return !base.isOwner;
  return !game.user.can("ACTOR_CREATE");
}

/** The actor a group names as its officer, or null where it names none or the actor is gone. */
export function officerOf(group) {
  const actor = docOf(group?.system?.unit?.officerUuid);
  return actor?.documentName === "Actor" ? actor : null;
}

/** What a group's officer is, as the kits' suits list it (`officerFactsOf`): its own stamp, the variant its stacks share, the kind of its chart row. */
export function officerFacts(group) {
  return officerFactsOf({
    generated: officerOf(group)?.flags?.[MODULE_ID]?.generated ?? null,
    stackVariants: (group?.system?.stacks ?? []).map((s) => stackFacts(s).variant),
    unit: orgHostOf(group?.token?.baseActor?.uuid ?? group?.uuid)?.row?.kind ?? "",
  });
}

/** A refusal for a seat that may not write the group. */
const refused = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/**
 * Take the kit off one stack: its items deleted by the ids recorded, its stat paths put back to what
 * they held, the record cleared. Bodies with a kit of their own keep it.
 * @returns {Promise<{ok: boolean, reason?: string, name?: string}>}
 */
export const takeOffStack = (group, stackKey) => inDraft(group, (ctx) => takeOffIn(ctx, stackKey));

/** `takeOffStack` on a draft: the stack's change is left in the draft for its one write. */
async function takeOffIn(ctx, stackKey) {
  const { group } = ctx;
  const stack = draftStack(ctx, stackKey);
  const given = heldKit(stack);
  if (!given) return refused("none");
  if (!group.isOwner) return refused("notOwner");
  if (stack.roster.some((m) => m.state === "deployed")) return refused("out");
  const base = stack.template?.uuid ? await fromUuid(stack.template.uuid).catch(() => null) : null;
  const written = base?.documentName === "Actor" && (await ownsBase(base, ctx, stackKey));
  if (written && !base.isOwner) return refused("base");
  if (written) {
    const held = givenItemIds(base, given, "stack");
    if (held.length) await base.deleteEmbeddedDocuments("Item", held);
    const update = { ...given.prior?.values, [`flags.${MODULE_ID}.${KIT_BASE_FLAG}`]: ownMark(group, stackKey) };
    const extras = `flags.${MODULE_ID}.extras`;
    update[`${extras}.kit`] = given.prior?.extrasKit ? foundry.data.operators.ForcedReplacement.create(given.prior.extrasKit) : unset();
    update[`${extras}.derived.kit`] = given.prior?.derivedKit ? foundry.data.operators.ForcedReplacement.create(given.prior.derivedKit) : unset();
    await base.update(update);
    Object.assign(ctx.extra, applyStackPrototype(ctx.stacks, stackKey, base));
  }
  if (given.mount) stack.gen = { ...stack.gen, mount: given.priorMount ?? {} };
  stack.kit = {};
  for (const m of stack.roster ?? []) hideStackKit(m, []);
  ctx.touched.add(stackKey);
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
export const giveToStack = (group, stackKey, bundle, opts = {}) => inDraft(group, (ctx) => giveIn(ctx, stackKey, bundle, opts));

/** `giveToStack` on a draft: the stack's change is left in the draft for its one write. */
async function giveIn(ctx, stackKey, bundle, { by = "hand" } = {}) {
  const { group } = ctx;
  const kit = kitOf(bundle);
  const stack = draftStack(ctx, stackKey);
  if (!kit || !stack) return refused("gone");
  if (!group.isOwner) return refused("notOwner");
  const skip = reach([stack], { scope: "stack", stackKey })[0].reason;
  if (skip) return refused(skip);
  if (await baseHeld(ctx, stack)) return refused("base");
  if (heldKit(stack)) await takeOffIn(ctx, stackKey);
  const base = await privateBase(ctx, stack);
  if (!base) return refused("noBase");
  const facts = stackFacts(stack);
  const { goods: given, missing } = await stampedGoods(bundle, "stack");
  // A human troop kit (it names its row) is put on and taken in hand; core reads a character's armour class from what is equipped.
  const goods = kit.row ? equipGoods(given) : given;
  const created = goods.length ? await base.createEmbeddedDocuments("Item", goods, { keepId: true }) : [];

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
  Object.assign(ctx.extra, applyStackPrototype(ctx.stacks, stackKey, base));
  const off = !suitReading(kit.suits, facts).suits;
  const itemIds = created.map((i) => i.id);
  // The creature a troop row names as its mount is the stack's mount where the library holds it; a stack's earlier mount is put back on take-off.
  const mount = await mountOf(kit.mount);
  const priorMount = stack.gen?.mount ?? {};
  if (mount) stack.gen = { ...stack.gen, mount };
  stack.kit = { ref: bundle.uuid, name: bundle.name, by, off, cite: kit.cite ?? "", base: base.uuid, itemIds, paths, prior, ...(kit.row ? { row: kit.row } : {}), ...(mount ? { mount: true, priorMount } : {}) };
  // A body with a kit of its own hides the stack kit's items, the new ones included.
  for (const m of stack.roster ?? []) hideStackKit(m, itemIds);
  ctx.touched.add(stackKey);
  return { ok: true, name: bundle.name, missing, off };
}

/**
 * Take the officer's kit off: its items deleted and the record cleared.
 * @returns {Promise<{ok: boolean, reason?: string, name?: string}>}
 */
export async function takeOffOfficer(group) {
  const officer = officerOf(group);
  const given = heldOfficerKit(officer);
  if (!given) return refused("none");
  if (!officer.isOwner) return refused("base");
  const held = givenItemIds(officer, given, "officer");
  if (held.length) await officer.deleteEmbeddedDocuments("Item", held);
  await officer.update({ [`flags.${MODULE_ID}.${OFFICER_FLAG}`]: unset() });
  return { ok: true, name: given.name };
}

/**
 * Give a kit to the group's officer: the kit's items are made on the officer's actor, stamped with the kit,
 * and nothing else changes. A kit the officer already wears is taken off first. A kit that does not suit is
 * given and the record marks it (`off`).
 * @param {Actor} group
 * @param {Item} bundle the kit
 * @param {{by?: "hand"|"roll"}} [opts] who chose it
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, missing?: string[], off?: boolean}>}
 */
export async function giveToOfficer(group, bundle, { by = "hand" } = {}) {
  const kit = kitOf(bundle);
  const officer = officerOf(group);
  if (!kit || !officer) return refused("gone");
  if (!officer.isOwner) return refused("base");
  if (heldOfficerKit(officer)) await takeOffOfficer(group);
  const { goods, missing } = await stampedGoods(bundle, "officer");
  const created = goods.length ? await officer.createEmbeddedDocuments("Item", goods, { keepId: true }) : [];
  const off = !suitReading(kit.suits, officerFacts(group)).suits;
  const record = { ref: bundle.uuid, name: bundle.name, by, off, cite: kit.cite ?? "", itemIds: created.map((i) => i.id) };
  await officer.update({ [`flags.${MODULE_ID}.${OFFICER_FLAG}`]: foundry.data.operators.ForcedReplacement.create(record) });
  return { ok: true, name: bundle.name, missing, off };
}

/** Take a body's own kit off: its stamped items, the tombstones it laid over the stack's kit, its stat paths. */
function clearBodyKit(delta, own) {
  const out = foundry.utils.deepClone(delta ?? {});
  const hidden = new Set(own.removed);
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
  const items = goods.map((g) => ({ _id: foundry.utils.randomID(), ...g }));
  const base = stack.template?.snapshot ?? {};
  const plan = statPlan(kit.stat, {
    role: facts.role,
    cellKit: await cellKitOf(stack, kit),
    current: currentOf(base),
  });
  const delta = foundry.utils.deepClone(member.delta ?? {});
  const hidden = (heldKit(stack)?.itemIds ?? []).filter((id) => (delta.items ?? []).every((i) => !(i?._id === id && i._tombstone)));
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
 * A result row of a batch: the stack, the group it stands in (`nested` where that is a group inside
 * the one the press was made on), its label (the group's name leads a nested one) and what was done.
 */
const rowOf = (g, nested, stack, rest) => ({ stack: stack.key, group: g.uuid, nested, label: stackLabel(g, stack, nested), ...rest });

/** The row that counts a nested group the seat does not own: none of its stacks is reached. */
const skippedGroup = (g) => ({ stack: "", group: g.uuid, nested: true, skippedGroup: true, label: g.name ?? "", result: refused("notOwner") });

/**
 * Run `work(ctx, stacks, nested)` on each group a scope reaches (`kitGroups`), the group first, each
 * written once after its stacks are done; a nested group the seat does not own is counted in the
 * rows (`skippedGroup`) where `counts(group)` holds, and its stacks are not read.
 */
async function eachGroup(group, scope, out, counts, work) {
  for (const { group: g, nested, owned } of kitGroups(group, scope)) {
    if (!owned) {
      if (counts(g)) out.push(skippedGroup(g));
      continue;
    }
    await inDraft(g, (ctx) => work(ctx, nested));
  }
}

/**
 * Give one kit at a scope: every stack of the group and of each group nested in it that the kit
 * suits (a stack that does not suit is left out, and a held one is refused), one stack, a body, or the officer.
 * @returns {Promise<{stack: string, group?: string, nested?: boolean, label: string, result: object}[]>}
 */
export async function giveKit(group, bundle, { scope, stackKey, memberKey = null, by = "hand" }) {
  const out = [];
  if (scope === "officer") {
    out.push({ stack: "", label: officerOf(group)?.name ?? "", result: await giveToOfficer(group, bundle, { by }) });
    return out;
  }
  if (scope === "body") {
    const stack = group.system.stackOf(stackKey);
    out.push({ stack: stackKey, label: stack?.template?.label ?? "", result: await giveToBody(group, stackKey, memberKey, bundle, { by }) });
    return out;
  }
  await eachGroup(group, scope, out, () => true, async (ctx, nested) => {
    for (const { stack, kind, reason } of reach(ctx.stacks, { scope, stackKey })) {
      const suited = scope === "group" ? suitingOf(bundle, stack).suits : true;
      if (kind === "skip") out.push(rowOf(ctx.group, nested, stack, { result: refused(reason) }));
      else if (suited) out.push(rowOf(ctx.group, nested, stack, { result: await giveIn(ctx, stack.key, bundle, { by }) }));
    }
  });
  return out;
}

/**
 * Take the kit off at a scope: every stack that holds one in the group and in each group nested in
 * it, one stack, a body, or the officer.
 * @returns {Promise<{stack: string, group?: string, nested?: boolean, label: string, result: object}[]>}
 */
export async function takeKitOff(group, { scope, stackKey, memberKey = null }) {
  if (scope === "body") return [{ stack: stackKey, label: "", result: await takeOffBody(group, stackKey, memberKey) }];
  if (scope === "officer") return [{ stack: "", label: officerOf(group)?.name ?? "", result: await takeOffOfficer(group) }];
  const out = [];
  await eachGroup(group, scope, out, (g) => g.system.stacks.some((s) => heldKit(s)), async (ctx, nested) => {
    for (const { stack, kind } of reach(ctx.stacks, { scope, stackKey })) {
      if (kind === "take" && heldKit(stack)) out.push(rowOf(ctx.group, nested, stack, { result: await takeOffIn(ctx, stack.key) }));
    }
  });
  return out;
}

/** A die of `1..n` thrown on the system's dice, so the roll is on the table's own dice and its rigs. */
async function dieOf(n) {
  return n <= 1 ? 1 : (await new Roll(`1d${n}`).evaluate()).total;
}

/**
 * Draw a kit at random for the officer from the kits that suit it (`officerCandidates`: those naming its
 * rank, else those naming none), each as likely as the next. A kit a hand gave is left alone while `leaveHand` holds.
 * @returns {Promise<{stack: string, label: string, state: "given"|"hand"|"none", result?: object}[]>}
 */
async function drawForOfficer(group, library, leaveHand) {
  const officer = officerOf(group);
  const row = (state, result) => ({ stack: "", label: officer?.name ?? "", state, ...(result ? { result } : {}) });
  if (!officer) return [row("none", refused("gone"))];
  if (leaveHand && heldOfficerKit(officer)?.by === "hand") return [row("hand")];
  const suiting = officerCandidates(library, officerFacts(group));
  const chosen = pickAt(suiting, await dieOf(suiting.length));
  if (!chosen) return [row("none")];
  return [row("given", await giveToOfficer(group, chosen, { by: "roll" }))];
}

/**
 * Draw a kit at random for every stack (or the one body, or the officer) the scope reaches, in the group and each
 * group nested in it, each from the kits that suit it, each as likely as the next. A stack a hand
 * gave a kit to is left alone while `leaveHand` holds, nested groups included; a stack no kit suits
 * is left as it is.
 * @returns {Promise<{stack: string, group?: string, nested?: boolean, label: string, state: "given"|"hand"|"none"|"skipped", result?: object}[]>}
 */
export async function drawKits(group, { scope, stackKey, memberKey = null, leaveHand = true, kits = null }) {
  const library = kits ?? (await kitBundles());
  if (scope === "officer") return drawForOfficer(group, library, leaveHand);
  const out = [];
  await eachGroup(group, scope, out, () => true, async (ctx, nested) => {
    for (const { stack, kind, reason } of reach(ctx.stacks, { scope, stackKey })) {
      const row = (state, result) => rowOf(ctx.group, nested, stack, { state, ...(result ? { result } : {}) });
      if (kind === "skip") {
        out.push(row("skipped", refused(reason)));
        continue;
      }
      const held = scope === "body" ? stack.roster.find((m) => m.key === memberKey)?.kit : heldKit(stack);
      if (leaveHand && held?.by === "hand") {
        out.push(row("hand"));
        continue;
      }
      const suiting = library.filter((b) => suitingOf(b, stack).suits);
      const chosen = pickAt(suiting, await dieOf(suiting.length));
      if (!chosen) {
        out.push(row("none"));
        continue;
      }
      const result = scope === "body" ? await giveToBody(ctx.group, stack.key, memberKey, chosen, { by: "roll" }) : await giveIn(ctx, stack.key, chosen, { by: "roll" });
      out.push(row("given", result));
    }
  });
  return out;
}

/** What a kit holds, from its rows: the count and the kinds, for the tooltip that says where the figure comes from. */
export function holdsOf(bundle) {
  const rows = bundleRows(bundle);
  return { count: rows.reduce((n, r) => n + r.count, 0), kinds: kindCounts(rows) };
}
