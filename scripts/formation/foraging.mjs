/**
 * Living off the country: foraging, hunting, and grazing. Every target, bonus,
 * cap and yield is printed and arrives through the `foraging` registered
 * document; what ships is which activities exist, who throws for each, and
 * how the modifiers combine.
 */
import { optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";
import { ENCOUNTER_TERRAINS } from "../lib/encounter-terrains.mjs";

/** The registered document these derivations read. */
export const FORAGING_DOC = "foraging";

/**
 * The three things a party can forage for.
 *
 * `perParty` is the structural difference that matters: water is one throw for
 * the whole order and the other two are one throw each.
 */
export const FORAGE_KINDS = Object.freeze({
  firewood: { label: "ACKS-FORMATION.forage.firewood", perParty: false, daily: false },
  water: { label: "ACKS-FORMATION.forage.water", perParty: true, daily: true },
  food: { label: "ACKS-FORMATION.forage.food", perParty: false, daily: true },
});

const table = (key) => optTable(FORAGING_DOC, key);

/**
 * Whether the party camps beside standing water, from a `travelOf` result: the
 * Judge's word (`camp.water`), a river being followed, or a river pick for the
 * encounter terrain (a pick with no ground of its own). Water is then taken
 * without a throw.
 */
export function standingWaterOf(travel) {
  return Boolean(travel?.camp?.water)
    || travel?.following === "river"
    || ENCOUNTER_TERRAINS[travel?.encounterTerrain]?.ground === null;
}

/**
 * The target for one kind of foraging, and what modifies it.
 *
 * Targets are keyed by terrain where the rules vary by terrain and by a single
 * `any` where they do not, so the same lookup serves all three kinds without
 * the caller knowing which is which.
 *
 * `automatic` is the water case: standing water skips the throw rather than
 * easing it, so a caller must check it before rolling anything.
 *
 * `willingToSteal` drops the territory part: settled country's forage is
 * somebody's crop, and a party that takes it anyway pays no penalty for
 * holding back. `weather` is the sky's signed modifier on the throw (RR
 * 277-279); it applies to firewood and water only, and a food forage ignores it.
 */
export function forageSpec({
  kind = "food", terrain = "", territory = "", standingWater = false, survival = false,
  weather = 0, willingToSteal = false,
} = {}) {
  const spec = FORAGE_KINDS[kind];
  if (!spec) return { ok: false, reason: "kind" };
  if (kind === "water" && standingWater) return { ok: true, automatic: true };

  const targets = table("targets")?.[kind];
  const target = numOrNull(targets?.[terrain] ?? targets?.any);
  if (target == null) return { ok: false, missing: "targets", kind, terrain };

  // Three things move the throw and they are different rules, so they are
  // three registered tables rather than one pre-summed target: hard country,
  // settled country whose "forage" is somebody's crop, and the proficiency.
  const parts = [];
  const add = (key, value) => { if (value) parts.push({ key, value }); };
  add("terrain", numOrNull(table("forageTerrain")?.[kind]?.[terrain]));
  add("territory", willingToSteal ? null : numOrNull(table("forageTerritory")?.[kind]?.[territory]));
  add("survival", survival ? numOrNull(table("survivalBonus")) : null);
  add("weather", kind === "firewood" || kind === "water" ? numOrNull(weather) : null);

  const bonus = parts.reduce((n, part) => n + part.value, 0);
  return { ok: true, target, bonus, parts, perParty: spec.perParty, kind };
}

/**
 * The specs of one kind for an order of foragers, each throw priced on what
 * its own thrower holds: that forager's Survival and that head's willingness
 * to steal. The party's one throw (`party`, read where `perParty` is set) has
 * no single thrower, so it takes the order's best: Survival if any forager
 * holds it, willing if any head is.
 *
 * Where the party throws once, its Survival bonus is the party's whoever makes
 * the throw (RR ch. 6, Hunting and Foraging: any adventurer holding the
 * proficiency is enough), so each `own` carries it and differs only by that
 * forager's willingness. `best` names who the party's figure is, for a surface
 * that lets one member throw it: an eligible forager whose own throw is the
 * party's in target and modifier, a Survival holder before any other, or -1
 * with none.
 * @param {object} common  `forageSpec`'s inputs other than the two per-forager ones
 * @param {{survival?: boolean, willingToSteal?: boolean, eligible?: boolean}[]} foragers
 *   `eligible: false` bars a forager from being `best` (a left member, a vehicle)
 * @returns {{own: object[], party: object, best: number}} `own` is in `foragers`' order
 */
export function forageSpecsOf(common, foragers = []) {
  const price = (survival, willingToSteal) => forageSpec({ ...common, survival, willingToSteal });
  const survival = foragers.some((f) => f.survival);
  const party = price(survival, foragers.some((f) => f.willingToSteal));
  const own = foragers.map((f) => price(party.perParty ? survival : Boolean(f.survival), Boolean(f.willingToSteal)));
  const holds = (s, n) => foragers[n].eligible !== false && s.target === party.target && s.bonus === party.bonus;
  if (!party.ok || party.automatic) return { own, party, best: -1 };
  const skilled = own.findIndex((s, n) => foragers[n].survival && holds(s, n));
  return { own, party, best: skilled !== -1 ? skilled : own.findIndex(holds) };
}

/**
 * How many throws the order gets for a party-wide forage.
 *
 * Water is one throw per group, and an order larger than a group throws again
 * for each — success feeding only the group that found it. A missing cap means
 * one throw rather than an invented number of them.
 */
export function partyThrows(mouths) {
  const cap = numOrNull(table("partyGroupSize"));
  const n = Math.max(0, Math.floor(Number(mouths) || 0));
  if (cap == null || cap <= 0) return 1;
  return Math.max(1, Math.ceil(n / cap));
}

/**
 * How many creatures each of the party's throws finds for, in order: the group
 * the page caps, the last throw taking what is left. No cap is one group of all.
 * @param {number} mouths
 * @returns {number[]}
 */
export function partyGroups(mouths) {
  const all = Math.max(0, Math.floor(mouths || 0));
  const throws = partyThrows(all);
  const size = throws > 1 ? numOrNull(table("partyGroupSize")) : all;
  return Array.from({ length: throws }, (_, n) => Math.min(size, all - n * size));
}

/**
 * One hunter's throw: the target, moved by how settled the country is and by the
 * hunter's own Survival (RR ch. 6, Hunting and Foraging). Game is scarce where
 * people are, and the sign of that modifier is the rule; its size is printed.
 */
export function huntSpec({ territory = "borderlands", survival = false, dogs = 0 } = {}) {
  const base = numOrNull(table("huntTarget"));
  if (base == null) return { ok: false, missing: "huntTarget" };
  const territoryMod = numOrNull(table("huntTerritory")?.[territory]) ?? 0;
  const skill = survival ? numOrNull(table("survivalBonus")) ?? 0 : 0;
  return { ok: true, target: base, bonus: territoryMod + skill, territory, dogs: dogPack(dogs) };
}

/**
 * A pack of hunting dogs: each throws, and each helps the others to a cap.
 *
 * The help is what makes a pack worth keeping — six dogs are not six lone dogs
 * — and the cap is what stops a kennel from being an autowin.
 */
export function dogPack(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!n) return null;
  const target = numOrNull(table("dogTarget"));
  if (target == null) return { throws: n, missing: "dogTarget" };
  const per = numOrNull(table("dogHelpPerDog")) ?? 0;
  const cap = numOrNull(table("dogHelpCap"));
  const raw = per * Math.max(0, n - 1);
  const bonus = cap == null ? raw : Math.min(raw, cap);
  return { throws: n, target, bonus };
}

/**
 * What one success yields, in the units the pool counts.
 *
 * Null when unimported: a forage that succeeded against a target nobody
 * imported has found something of unknown size, and guessing its size is how a
 * party gets fed on numbers we invented.
 */
export function forageYield(kind) {
  const y = table("yields")?.[kind];
  const amount = numOrNull(y?.amount);
  if (amount == null) return null;
  return { amount, feeds: numOrNull(y?.feeds), unit: typeof y?.unit === "string" ? y.unit : null };
}

/**
 * The person-days of food or water one success brings a creature or a forager:
 * a yield counted in days is its amount, one weighed in stone is the creatures
 * its whole weight feeds. Null where it feeds nobody (firewood).
 * @param {ReturnType<typeof forageYield>} yielded
 * @returns {number|null}
 */
export function yieldDays(yielded) {
  if (!yielded) return null;
  return yielded.unit === "days" ? yielded.amount : yielded.feeds;
}

/**
 * Whether an animal can graze here, and what it costs it.
 *
 * Three structural facts: grazing normally costs the whole day; some kinds
 * graze on their ancillary hours alone and so can still travel; and barren
 * country feeds only what already lives there. Which kinds are which is a
 * registered list, because the book names them.
 */
export function grazingSpec({ kind = "", terrain = "", native = false } = {}) {
  const barren = table("barrenTerrains");
  if (Array.isArray(barren) && barren.includes(terrain) && !native) {
    return { canGraze: false, reason: "barren" };
  }
  const efficient = table("efficientGrazers");
  const onAncillary = Array.isArray(efficient) && efficient.includes(kind);
  return { canGraze: true, onAncillary, costsDay: !onAncillary };
}

/** True once the registry can resolve any of this. */
export function foragingReady() {
  return Boolean(table("targets")) || numOrNull(table("huntTarget")) != null;
}
