/**
 * Kits given to the bodies of a group, as plain data: which bundles are kits,
 * what a kit suits, which stacks a scope reaches, the draw, the stat side a
 * kit writes and the rows and chips the group sheet and the Kits window show.
 * Foundry-free; `kit-give.mjs` makes the writes. A kit is a core bundle whose
 * flag `flags.acks-extras.kit` is `{stat, suits, cite, unresolved}`
 * (`importer/kit-presets.mjs`); a Judge's own kit carries the same flag with
 * what it suits filled in by hand.
 */
import { MODULE_ID } from "./constants.mjs";
import { STANDARD_ROLE } from "./roles.mjs";
import { KIT_RANKS, kitArmourClass, kitDamage } from "./kits.mjs";
import { NO_TROOP } from "./organisation.mjs";
import { groupTree } from "../lib/group-logic.mjs";
import { peopleOf, troopKitKey } from "../henchmen/rules/troops.mjs";

/** The flag key a bundle carries its kit data under. */
export const KIT_FLAG = "kit";

/** The flag a given item carries, naming the kit it came from: `{ref, scope}`. */
export const GIVEN_FLAG = "kitFrom";

/** The flag that marks a base actor as one stack's own: `<group uuid>#<stack key>` of the stack it was made for. */
export const KIT_BASE_FLAG = "kitBase";

/** The flag a group's officer carries for the kit it wears: `{ref, name, by, off, cite, itemIds}`. */
export const OFFICER_FLAG = "kitOfficer";

/** The kit an officer wears, or null: the record on its actor, which holds only while it names a kit. */
export const heldOfficerKit = (officer) => {
  const record = officer?.flags?.[MODULE_ID]?.[OFFICER_FLAG];
  return record?.ref ? record : null;
};

/**
 * The kit a stack wears, or null. The record names the base it was laid on (`base`), and holds
 * only while the stack still stands on it: a stack re-pointed at another creature, by the
 * organisation chart's troop Edit or a drop on its row, no longer wears the old base's items.
 */
export const heldKit = (stack) => (stack?.kit?.ref && stack.kit.base && stack.kit.base === stack.template?.uuid ? stack.kit : null);

/**
 * Hide a stack kit's items from a recorded body that wears a kit of its own: the tombstones it
 * laid over the stack's earlier kit are taken out of its delta, and one is laid over each of `ids`,
 * which its record keeps as `removed`. A body with no kit of its own is left as it is. Mutates the
 * plain roster record.
 * @param {object} member a roster record
 * @param {string[]} ids the item ids the stack's kit now holds, none where it holds none
 */
export function hideStackKit(member, ids) {
  if (!member?.kit?.ref) return;
  const old = new Set(member.kit.removed);
  const items = (member.delta?.items ?? []).filter((i) => !(i?._tombstone && old.has(i._id)));
  items.push(...ids.map((id) => ({ _id: id, _tombstone: true })));
  member.delta ??= {};
  if (items.length) member.delta.items = items;
  else delete member.delta.items;
  member.kit.removed = [...ids];
}

export { KIT_RANKS };

/** The scopes a kit is given at. */
export const SCOPES = Object.freeze(["group", "stack", "body", "officer"]);

const fold = (v) => String(v ?? "").trim().toLowerCase();
const listOf = (v) => (Array.isArray(v) ? v.map(fold).filter(Boolean) : []);
const isNum = (n) => n !== null && n !== undefined && n !== "" && Number.isFinite(Number(n));

/**
 * Whether a library row or document is a bundle carrying the kit flag: the one test the library's narrow
 * readers (`libraryDocsWhere`, `libraryHeld`) are handed, which see `{type, flags}` only. The flag path
 * is declared in `LIBRARY_INDEX_FIELDS`.
 */
export const isKitRow = (row) => row?.type === "bundle" && Boolean(row.flags?.[MODULE_ID]?.[KIT_FLAG]);

/** The id of the book a kit bundle was read from (the importer's stamp), "" for a kit made by hand. */
export const kitBook = (item) => String(item?.flags?.[MODULE_ID]?.cookbook?.book ?? "");

/** A bundle's kit data, or null where the bundle is no kit. */
export function kitOf(item) {
  if (item?.type !== "bundle") return null;
  const kit = item.flags?.[MODULE_ID]?.[KIT_FLAG];
  return kit && typeof kit === "object" ? kit : null;
}

/**
 * What a stack's creature is, as the kit's suits list it: the variant, the rank,
 * and the special-troop key of the organisation's troop axis (`troop`), as its
 * generation chose them (`flags.acks-extras.generated.choices`). A creature
 * nothing generated gives blanks, which no list names, except that a stack with no
 * generated variant that records the troop type it was hired as (`service.type`, with
 * `service.veteran` where it is one) reads as the variant of its people and that troop's key
 * (`troopKitKey`); the generation stamp is never written for it.
 * @param {object|null} generated
 * @param {{type?: string, veteran?: boolean, people?: string}|null} [service] what a stack records of its hire
 */
export function factsOf(generated, service = null) {
  const choices = generated?.choices ?? {};
  const hired = !choices.variant && service?.type ? { variant: peopleOf(service), troop: troopKitKey({ type: service.type, veteran: service.veteran === true }) } : null;
  return { variant: fold(choices.variant) || fold(hired?.variant), role: fold(choices.role) || STANDARD_ROLE, troop: fold(choices.troop) || fold(hired?.troop) || NO_TROOP };
}

/**
 * What a group's officer is, as the kit's suits list it. `generated` is the officer's own generation
 * stamp (null for a person the Judge linked), `stackVariants` the variant of each of the group's stacks and
 * `unit` the kind its chart row names. The variant is the officer's own where it was generated, else the one
 * variant every stack shares, blank where they differ. The ranks are the officer's own, where it was
 * generated with one, and `leader`; the unit is blank for a group on no chart.
 * @returns {{variant: string, role: string, roles: string[], troop: string, unit: string}}
 */
export function officerFactsOf({ generated = null, stackVariants = [], unit = "" } = {}) {
  const own = factsOf(generated);
  const shared = new Set(stackVariants.map(fold).filter(Boolean));
  const role = generated?.choices?.role ? own.role : "";
  return {
    variant: own.variant || (shared.size === 1 ? [...shared][0] : ""),
    role,
    roles: [...new Set([role, "leader"].filter(Boolean))],
    troop: own.troop,
    unit: fold(unit),
  };
}

/**
 * The kits an officer may draw from `bundles`: those that suit its facts and name a rank, else, where none
 * does, those that suit and name none (a unit's own gear, which dresses its leader as it dresses the rest).
 * @returns {Item[]}
 */
export function officerCandidates(bundles, facts) {
  const suiting = (bundles ?? []).filter((b) => suitReading(kitOf(b)?.suits, facts).suits);
  const named = suiting.filter((b) => listOf(kitOf(b)?.suits?.roles).length);
  return named.length ? named : suiting;
}

/**
 * What a creature dropped on a kit's variant list does, from the creature's generation stamp
 * (`flags.acks-extras.generated`) and the variants the kit already lists: `add` its variant, `have`
 * (the list names it, folded as `suitReading` folds), or `none` (no variant was stamped, so no row is
 * made). `variant` is the stamped key as written, for the row that is added.
 * @param {string[]} stored the kit's own `suits.variants`
 * @returns {{kind: "add"|"have"|"none", variant: string}}
 */
export function variantDrop(stored, generated) {
  const variant = String(generated?.choices?.variant ?? "").trim();
  if (!variant) return { kind: "none", variant: "" };
  return { kind: listOf(stored).includes(fold(variant)) ? "have" : "add", variant };
}

/**
 * Whether a kit suits a creature: every group of the kit that lists something
 * must list the creature's own. A list of troop types names the organisation's
 * special-troop keys and is met by the creature's own. A kit listing nothing in any group says nothing
 * of what it suits and suits nothing; `misses` names the groups that left the
 * creature out. `suits.notUnits` is an exclusion beside those groups: a kit that names a kind of unit
 * there (a plural tolerated) misses `units` when `facts.unit` is that kind, and says nothing by it. A
 * blank `facts.unit` is never excluded. The ranks a creature holds are `facts.role` and each of `facts.roles`,
 * and a list of ranks is met by any of them.
 * @returns {{suits: boolean, says: boolean, misses: string[]}}
 */
export function suitReading(suits, facts) {
  const lists = { variants: listOf(suits?.variants), roles: listOf(suits?.roles), troops: listOf(suits?.troops) };
  const says = Object.values(lists).some((l) => l.length);
  if (!says) return { suits: false, says: false, misses: [] };
  const misses = [];
  if (lists.variants.length && !lists.variants.includes(facts?.variant)) misses.push("variants");
  const held = [facts?.role, ...(Array.isArray(facts?.roles) ? facts.roles : [])].map(fold).filter(Boolean);
  if (lists.roles.length && held.every((r) => !lists.roles.includes(r))) misses.push("roles");
  if (lists.troops.length && !lists.troops.includes(facts?.troop)) misses.push("troops");
  const unit = fold(facts?.unit).replace(/s$/, "");
  if (unit && listOf(suits?.notUnits).some((n) => n.replace(/s$/, "") === unit)) misses.push("units");
  return { suits: !misses.length, says: true, misses };
}

/**
 * The boxes of one suits group on a bundle's sheet: each listed `{value, label}` once, then each stored
 * value the list lacks, so ticking a box never drops a key the vocabulary does not name. A value is
 * ticked where the kit stores it, matched as the suit reading matches it.
 * @param {{value: string, label?: string}[]} listed
 * @param {string[]} stored the kit's own list for this group
 * @returns {{value: string, label: string, checked: boolean}[]}
 */
export function suitBoxes(listed, stored) {
  const ticked = new Set(listOf(stored));
  const seen = new Set();
  const boxes = [];
  for (const { value, label } of listed ?? []) {
    const key = fold(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    boxes.push({ value, label: label || value, checked: ticked.has(key) });
  }
  for (const raw of Array.isArray(stored) ? stored : []) {
    const key = fold(raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    boxes.push({ value: String(raw).trim(), label: String(raw).trim(), checked: true });
  }
  return boxes;
}

/** Why a stack takes no kit now: `label` (no creature behind it) or `out` (bodies on the map), else null. */
export function skipReason(stack) {
  if (!(stack?.template?.uuid || stack?.template?.snapshot?.type)) return "label";
  if ((stack?.roster ?? []).some((m) => m.state === "deployed")) return "out";
  return null;
}

/**
 * A human troop kit's goods with what the body puts on and takes in hand equipped, read from each item's own
 * data: every piece of armour and every shield, and one weapon, the first melee weapon that is not thrown, else
 * the first missile one. A stack of more than one is never equipped (an equipped stack is divided by the
 * equipment feature, and what it splits off is no part of the kit's record).
 * @param {object[]} goods plain item data as `stampedGoods` makes it
 * @returns {object[]}
 */
export function equipGoods(goods) {
  const single = (g) => Number(g.system?.quantity ?? 1) === 1;
  const arm = (g) => g.type === "weapon" && single(g) && !g.system?.special?.thrown;
  const wield = goods.find((g) => arm(g) && g.system?.melee === true) ?? goods.find((g) => arm(g) && g.system?.missile === true);
  return goods.map((g) => (single(g) && (g.type === "armor" || g === wield) ? { ...g, system: { ...g.system, equipped: true } } : g));
}

/** The candidate a die of `1..n` picks. */
export const pickAt = (candidates, die) => (candidates.length ? candidates[(Math.max(1, Math.floor(Number(die) || 1)) - 1) % candidates.length] : null);

/**
 * What a kit's stat side writes onto a creature: `{writes, extrasKit, derived}`.
 * A rank and file takes the row's figures as they stand. A leader takes the
 * row's move and morale, and its armour class and damage modifier only through
 * the family's own leader cell for that kit (`cellKit`, `extras.kit` with its
 * `memberAc` and `memberDamage`) worked out by `kitArmourClass` and `kitDamage`;
 * with no such cell those two stay as they are. `current` is the creature's own
 * `{ac, melee}`.
 */
export function statPlan(stat, { role = STANDARD_ROLE, cellKit = null, current = {} } = {}) {
  const writes = {};
  if (!stat || typeof stat !== "object") return { writes, extrasKit: null, derived: null };
  const leader = Boolean(role) && role !== STANDARD_ROLE;
  let derived = null;
  if (isNum(stat.move)) writes["system.movement.base"] = Number(stat.move);
  if (isNum(stat.morale)) writes["system.details.morale"] = Number(stat.morale);
  if (!leader) {
    if (isNum(stat.ac)) writes["system.ac.value"] = Number(stat.ac);
    if (isNum(stat.damage)) {
      writes["system.damage.mod.melee"] = Number(stat.damage);
      writes["system.damage.mod.missile"] = Number(stat.damage);
    }
  } else if (cellKit) {
    const named = { troop: cellKit.troop, label: cellKit.label, cite: cellKit.cite ?? "" };
    const ac = kitArmourClass(cellKit, current.ac);
    if (ac) {
      writes["system.ac.value"] = ac.value;
      derived = { ...ac, ...named, memberAc: cellKit.memberAc ?? null };
    }
    const damage = kitDamage(cellKit, current.melee);
    if (damage && !damage.missing) {
      writes["system.damage.mod.melee"] = damage.value;
      writes["system.damage.mod.missile"] = damage.value;
      derived = { ...(derived ?? named), damage };
    }
  }
  const extrasKit = leader && cellKit ? { ...cellKit } : { ...stat, role: leader ? role : STANDARD_ROLE };
  return { writes, extrasKit, derived };
}

/** How many of a bundle's rows are of each type, for the tooltip that says what a kit holds. */
export function kindCounts(rows) {
  const counts = new Map();
  for (const row of rows ?? []) counts.set(row.type, (counts.get(row.type) ?? 0) + row.count);
  return [...counts].map(([type, n]) => ({ type, n }));
}

/**
 * The groups a scope reaches: at "group" the group and every group nested in it at any depth
 * (lib's `groupTree`, cycle-guarded, the group first), else the group alone. `owned` is Foundry
 * ownership, which a GM holds of all; the group itself is always `owned` here, since a refusal at
 * its own stacks is the writes' to make. A nested group the seat does not own is left to the
 * caller to skip and count.
 * @returns {{group: Actor, nested: boolean, owned: boolean}[]}
 */
export function kitGroups(group, scope) {
  const tree = scope === "group" ? groupTree(group) : [];
  if (!tree.length) return [{ group, nested: false, owned: true }];
  return tree.map((g, i) => ({ group: g, nested: i > 0, owned: i === 0 || Boolean(g.isOwner) }));
}

/** The stack row's name, led by its group's where the stack stands in a nested group. */
export const stackLabel = (group, stack, nested) => {
  const own = stack?.template?.label ?? "";
  return nested ? `${group.name} · ${own}` : own;
};

/**
 * Which stacks a scope reaches, and what each does: `{stack, kind, reason}` with
 * `kind` "take" (a kit may go on), "skip" (`reason`: `label` or `out`). A stack
 * the chosen scope names alone is reached at "stack" and "body"; "group" reaches
 * every stack of the group it is handed (`kitGroups` names the groups).
 */
export function reach(stacks, { scope, stackKey }) {
  const named = scope === "group" ? stacks : stacks.filter((s) => s.key === stackKey);
  return named.map((stack) => {
    const reason = skipReason(stack);
    return { stack, kind: reason ? "skip" : "take", reason };
  });
}

/**
 * The chip a stack's row wears: the given kit's name, or none. `hand` marks a
 * kit a Judge gave, which a later draw leaves alone.
 */
export function chipOf(stack) {
  const k = heldKit(stack);
  if (!k) return null;
  return { name: k.name, by: k.by, hand: k.by === "hand", off: Boolean(k.off), cite: k.cite };
}
