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
import { STANDARD_ROLE } from "../importer/leader-roles.mjs";
import { kitArmourClass, kitDamage } from "./kits.mjs";
import { NO_TROOP } from "./organisation.mjs";

/** The flag key a bundle carries its kit data under. */
export const KIT_FLAG = "kit";

/** The flag a given item carries, naming the kit it came from: `{ref, scope}`. */
export const GIVEN_FLAG = "kitFrom";

/** The scopes a kit is given at. */
export const SCOPES = Object.freeze(["group", "stack", "body"]);

const fold = (v) => String(v ?? "").trim().toLowerCase();
const listOf = (v) => (Array.isArray(v) ? v.map(fold).filter(Boolean) : []);
const isNum = (n) => n !== null && n !== undefined && n !== "" && Number.isFinite(Number(n));

/** A bundle's kit data, or null where the bundle is no kit. */
export function kitOf(item) {
  if (item?.type !== "bundle") return null;
  const kit = item.flags?.[MODULE_ID]?.[KIT_FLAG];
  return kit && typeof kit === "object" ? kit : null;
}

/**
 * What a stack's creature is, as the kit's suits list it: the variant, the rank,
 * the troop type of the organisation tables (`troop`) and the troop kit it was
 * generated in (`kit`), as its generation chose them
 * (`flags.acks-extras.generated.choices`). A creature nothing generated gives
 * blanks, which no list names.
 */
export function factsOf(generated) {
  const choices = generated?.choices ?? {};
  return { variant: fold(choices.variant), role: fold(choices.role) || STANDARD_ROLE, troop: fold(choices.troop) || NO_TROOP, kit: fold(choices.kit) };
}

/**
 * Whether a kit suits a creature: every group of the kit that lists something
 * must list the creature's own. A list of troop types is met by the creature's
 * troop type or by the troop kit it was generated in. A kit listing nothing in any group says nothing
 * of what it suits and suits nothing; `misses` names the groups that left the
 * creature out.
 * @returns {{suits: boolean, says: boolean, misses: string[]}}
 */
export function suitReading(suits, facts) {
  const lists = { variants: listOf(suits?.variants), roles: listOf(suits?.roles), troops: listOf(suits?.troops) };
  const says = Object.values(lists).some((l) => l.length);
  if (!says) return { suits: false, says: false, misses: [] };
  const misses = [];
  if (lists.variants.length && !lists.variants.includes(facts?.variant)) misses.push("variants");
  if (lists.roles.length && !lists.roles.includes(facts?.role)) misses.push("roles");
  if (lists.troops.length && !lists.troops.includes(facts?.troop) && !lists.troops.includes(facts?.kit)) misses.push("troops");
  return { suits: !misses.length, says: true, misses };
}

/** Why a stack takes no kit now: `label` (no creature behind it) or `out` (bodies on the map), else null. */
export function skipReason(stack) {
  if (!(stack?.template?.uuid || stack?.template?.snapshot?.type)) return "label";
  if ((stack?.roster ?? []).some((m) => m.state === "deployed")) return "out";
  return null;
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
  const leader = !!role && role !== STANDARD_ROLE;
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
 * Which stacks a scope reaches, and what each does: `{stack, kind, reason}` with
 * `kind` "take" (a kit may go on), "skip" (`reason`: `label` or `out`). A stack
 * the chosen scope names alone is reached at "stack" and "body"; "group" reaches
 * every stack of the group itself.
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
  const k = stack?.kit;
  if (!k?.ref) return null;
  return { name: k.name, by: k.by, hand: k.by === "hand", off: !!k.off, cite: k.cite };
}
