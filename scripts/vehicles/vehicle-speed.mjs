/**
 * How fast a vehicle actually goes today — the question with the most inputs
 * in the whole ruleset, and the reason vehicles are not just containers.
 *
 * A galley's printed speed is the speed of a galley with every oar manned, a
 * fed crew, a stepped mast and a moderate wind. Take any of those away and the
 * number changes, and the rules for each live in a different section of the
 * book. This module gathers them into one derivation so a sheet can show the
 * real number and say what reduced it.
 *
 * WHAT MOVES A VESSEL (RR ch. 7):
 *  - **missing rowers** reduce rowing speed IN PROPORTION to the shortfall,
 *    not a step on a table, and missing sailors reduce sailing speed only
 *    past the share the page lets her spare by day (the imported `crew` table);
 *  - **crew condition** (underfed, starving, dehydrated) scales speed under
 *    oar or sail, by what the imported `hunger` table prints for each rung,
 *    and starts rolling morale — a mutiny problem, not only a speed one;
 *  - **wind** multiplies sail speed across its printed bands, from a dead
 *    calm up through a strong wind, and past that it starts costing the
 *    oars too;
 *  - **a stowed mast** costs the bigger galleys a flat amount of oar sprint
 *    and cruise (the imported `mast` table), because there is no room to
 *    work the oars.
 *
 * WHAT MOVES A CART is simpler and stranger: the printed rows pair a LOAD
 * with a SPEED, so a cart does not have a speed and a capacity — it has a
 * speed that depends on how much it is carrying. Loading one more sack can
 * halve the day's travel.
 *
 * Every function here is arithmetic over plain objects: no documents, no dice.
 */

import { optTable, bracketRow } from "../lib/tables.mjs";

/** The registered ruledata documents this module's ground and wind read. */
export const TRAVEL_DOC = "travel";
/** The id of the registered `voyages` document. */
export const VOYAGES_DOC = "voyages";
/** The id of the registered `weather` document. */
export const WEATHER_DOC = "weather";

/** The Seafaring rank that makes a master mariner (RR ch. 3, RR ch. 7); null until imported. */
export function masterMarinerRank() {
  const rank = Number(optTable(VOYAGES_DOC, "masterMariner")?.rank);
  return Number.isInteger(rank) && rank >= 1 ? rank : null;
}

/** Whether a Seafaring rank is a master mariner's; false while the rank is not imported. */
export function isMasterMariner(rank) {
  const master = masterMarinerRank();
  return master != null && (Number(rank) || 0) >= master;
}

/**
 * Ground: the STRUCTURAL half only — which terrains exist, which of them
 * refuse wheels without a road, which turn to mud under rain (`mudProne`),
 * and each one's label. What each terrain is WORTH is printed, and arrives
 * through the `travel` registered tables from the reader's own book; absent
 * tables read as ×1 and say so.
 */
export const TERRAIN = Object.freeze({
  grassland: { label: "ACKS-VEHICLES.terrain.grassland", mudProne: true },
  scrubland: { label: "ACKS-VEHICLES.terrain.scrubland", mudProne: true },
  barrens: { label: "ACKS-VEHICLES.terrain.barrens" },
  desert: { label: "ACKS-VEHICLES.terrain.desert", wheelsNeedRoad: true },
  hills: { label: "ACKS-VEHICLES.terrain.hills" },
  forest: { label: "ACKS-VEHICLES.terrain.forest", wheelsNeedRoad: true },
  jungle: { label: "ACKS-VEHICLES.terrain.jungle" },
  mountains: { label: "ACKS-VEHICLES.terrain.mountains", wheelsNeedRoad: true },
  swamp: { label: "ACKS-VEHICLES.terrain.swamp", wheelsNeedRoad: true },
  mud: { label: "ACKS-VEHICLES.terrain.mud" },
  snow: { label: "ACKS-VEHICLES.terrain.snow" },
});

/** The roads a party can be following. Their worth lives in the tables. */
export const ROAD_KINDS = Object.freeze(["none", "earth", "gravel", "paved"]);

/**
 * What the ground does to a vehicle's speed.
 *
 * ORDER MATTERS and the book says so: the road multiplier is applied AFTER
 * the terrain it passes through — the road makes bad country passable, it
 * does not make it good country. A road row may name conditions that null it
 * (`ineffectiveIf`: an earthen road in heavy rain is worth nothing, exactly
 * when a caravan wishes it were), and a driver with Driving is worth the
 * row's better rate — on a road, and nowhere else.
 *
 * Values come from the `travel` registered tables (`terrainMultipliers`:
 * terrain key → factor; `roads`: road kind → {multiplier, drivingMultiplier,
 * ineffectiveIf[]}) and — for the sky — from the `weather` document's
 * `conditionSpeed` table (condition key → factor, cumulative, per JJ ch. 2).
 * With no tables imported every factor is ×1 and ONE `tablesMissing` part
 * says why the ground and the weather are not counting.
 *
 * @param {object} o
 * @param {string} o.terrain a key of TERRAIN
 * @param {string|boolean} o.road a ROAD_KINDS key; `true` reads as earth
 * @param {boolean} o.driverProficient the reins are held by someone with Driving
 * @param {boolean} o.raining / @param {boolean} o.snowing the manual
 *   flags; a road row naming them in `ineffectiveIf` is nulled by them
 * @param {string[]} [o.conditions] active weather-condition keys (the
 *   formation's `conditionsOf`); each multiplies by its imported factor, and
 *   a road row may name any of them in `ineffectiveIf`. A muddy footing is
 *   lifted by a paved road — the one carve-out the mud rule states.
 * @param {number|null} [o.footing] what the ground is to a party that is all
 *   sure-footed, in place of the terrain's own multiplier; a zone's stands over it
 * @param {{factor: number, name?: string, cite?: string}|null} [o.zone] the
 *   multiplier a zone states for the ground it covers (`journeyTravel`). It
 *   stands in the terrain's place, never on top of it, so the ground's own
 *   multiplier is not read, and an unimported terrain table is not missing,
 *   where one is stated.
 */
export function travelMultiplier({ terrain = "grassland", road = "none", driverProficient = false, raining = false, snowing = false, conditions = null, zone = null, footing = null } = {}) {
  const ground = TERRAIN[terrain] ?? TERRAIN.grassland;
  const parts = [];
  let multiplier = 1;
  let missing = false;

  const terrains = optTable(TRAVEL_DOC, "terrainMultipliers");
  const t = Number(terrains?.[terrain]);
  const stated = Number(zone?.factor);
  if (Number.isFinite(stated) && stated > 0) {
    multiplier *= stated;
    parts.push({ key: "terrain.zone", factor: stated, zone: String(zone.name ?? ""), cite: String(zone.cite ?? "") });
  } else if (footing !== null) {
    multiplier *= footing;
    parts.push({ key: "terrain.sureFooted", factor: footing });
  } else if (Number.isFinite(t) && t > 0) {
    multiplier *= t;
    parts.push({ key: `terrain.${terrain}`, factor: t });
  } else {
    missing = true;
  }

  // The words a road row's `ineffectiveIf` can match: the manual
  // flags and every active condition key, one vocabulary.
  const active = new Set(conditions);
  if (raining || active.has("rainy")) active.add("raining");
  if (snowing || active.has("snowy")) active.add("snowing");

  let pavedHolds = false;
  // A bare "on a road" flag (the sheet's checkbox) reads as the plainest kind,
  // the same reading `canEnter` gives it.
  const roadKind = road === true ? "earth" : road;
  if (roadKind && roadKind !== "none" && ROAD_KINDS.includes(roadKind)) {
    const row = optTable(TRAVEL_DOC, "roads")?.[roadKind];
    if (row) {
      const nulledBy = row.ineffectiveIf ?? [];
      const washedOut = nulledBy.some((k) => active.has(k));
      pavedHolds = roadKind === "paved" && !washedOut;
      const factor = washedOut ? 1 : Number(driverProficient ? (row.drivingMultiplier ?? row.multiplier) : row.multiplier) || 1;
      multiplier *= factor;
      // A washed-out road contributes ×1 but must still SAY so — `note`
      // marks the parts that render despite a silent factor.
      parts.push({ key: washedOut ? "road.washedOut" : driverProficient ? "road.driver" : "road.plain", factor, ...(washedOut ? { note: true } : {}) });
    } else {
      missing = true;
    }
  }

  // Each condition is worth what the imported table says, cumulatively.
  // Mud alone yields to pavement: a paved road that still holds lifts the
  // muddy factor (and says so), while snow cares for no road.
  if (active.size) {
    const factors = optTable(WEATHER_DOC, "conditionSpeed");
    if (factors) {
      for (const key of conditions ?? []) {
        const f = Number(factors[key]);
        if (!Number.isFinite(f) || f <= 0 || f === 1) continue;
        if (key === "muddy" && pavedHolds) {
          parts.push({ key: "mudPaved", factor: 1, note: true });
          continue;
        }
        multiplier *= f;
        parts.push({ key: `condition.${key}`, factor: f });
      }
    } else if ((conditions ?? []).length) {
      missing = true;
    }
  }

  if (missing) parts.push({ key: "tablesMissing", factor: 1, missing: true, note: true });
  return { multiplier, parts, ground, missing };
}

/**
 * A vehicle's miles a day on a road, held to the most that kind of road lets a
 * vehicle make (RR p. 150), from the imported `roadLimits` table. The limit is
 * on what the road adds: a vehicle faster than it off the road keeps its pace.
 * @param {string} road a ROAD_KINDS key
 * @param {{on: number, off: number}} miles what it makes with the road's multiplier and without
 * @returns {number}
 */
export function heldToRoad(road, { on, off }) {
  const most = Number(optTable(TRAVEL_DOC, "roadLimits")?.[road]);
  return most > 0 ? Math.max(Math.min(on, off), Math.min(on, most)) : on;
}

/**
 * Wind: the STRUCTURAL half — which strengths exist, their labels, and the
 * rules keyed to a band's IDENTITY (strong and worse forbid tacking except
 * to a master mariner; a gale may set her adrift; still air turns drizzle
 * to mist and rain to fog on land, `stills`; the top two bands impose the
 * windy and stormy weather CONDITIONS, `condition`). The 2d6 band edges and
 * the sail/oar factors are printed, and read from the `voyages` registered
 * table `windStrength` (rows {key, min, max, sail, oar, nextDay}). Land and
 * sea share this one ladder — the weather generator writes the same keys
 * `seaSpeeds` reads.
 */
export const WIND = Object.freeze({
  still: { label: "ACKS-VEHICLES.wind.still", icon: "fa-feather", stills: true },
  gentle: { label: "ACKS-VEHICLES.wind.gentle", icon: "fa-leaf" },
  moderate: { label: "ACKS-VEHICLES.wind.moderate", icon: "fa-wind" },
  strong: { label: "ACKS-VEHICLES.wind.strong", icon: "fa-wind", noTack: true },
  veryStrong: { label: "ACKS-VEHICLES.wind.veryStrong", icon: "fa-wind", noTack: true, condition: "windy" },
  gale: { label: "ACKS-VEHICLES.wind.gale", icon: "fa-tornado", noTack: true, mayDrift: true, condition: "stormy" },
});

/** The registered wind row for a strength key, or null. */
export function windSpec(key) {
  const rows = optTable(VOYAGES_DOC, "windStrength");
  if (!Array.isArray(rows)) return null;
  return rows.find((r) => r?.key === key) ?? null;
}

/** The wind a roll (its seasonal modifier included) landed on; moderate when no table is in. */
export function windFor(roll) {
  const rows = optTable(VOYAGES_DOC, "windStrength");
  if (!Array.isArray(rows)) return "moderate";
  const row = bracketRow(rows, Number(roll) || 0);
  return WIND[row?.key] ? row.key : "moderate";
}

/**
 * What the crew's belly does to a vessel's every speed, from the imported `hunger`
 * table (RR p. 321). Starving outranks underfed — a crew is not penalized for
 * both at once. A crew that is neither is ×1; a rung the table does not
 * carry answers null, and so does every speed it would scale.
 */
export function conditionMultiplier({ underfed = false, starving = false } = {}) {
  const rung = starving ? "starving" : underfed ? "underfed" : null;
  if (!rung) return 1;
  const share = Number(optTable(VOYAGES_DOC, "hunger")?.[rung]);
  return Number.isFinite(share) && share > 0 && share < 1 ? share : null;
}

/**
 * The flat feet a stowed mast takes off oar sprint and cruise (RR p. 316),
 * from the imported `mast` table; null until imported.
 */
export function stowedMastFeet() {
  const feet = Number(optTable(VOYAGES_DOC, "mast")?.stowedFeet);
  return Number.isFinite(feet) && feet > 0 ? feet : null;
}

/** @typedef {{key?: string, motive?: boolean, required?: number, aboard?: number}} CrewRow one bench of a vessel's crew */

/**
 * How completely a vessel is manned, as a fraction, counting only the roles
 * that actually drive it. Marines do not row.
 *
 * A vessel with no motive role defined at all is treated as fully manned:
 * absence of a crew requirement is a rowboat, not a ghost ship.
 * @param {CrewRow[]} roles
 * @returns {number}
 */
export function crewFraction(roles = []) {
  const motive = roles.filter((r) => r.motive && Number(r.required) > 0);
  if (!motive.length) return 1;
  // The WORST-manned role governs. A galley with every sailor and half its
  // rowers is a half-speed galley; the full sail crew cannot row for them.
  return motive.reduce((worst, r) => {
    const have = Math.min(Number(r.aboard) || 0, Number(r.required) || 0);
    return Math.min(worst, have / Number(r.required));
  }, 1);
}

/**
 * The crew rows that drive her under oar or under sail: every one but the
 * other's own bench, or all of them where that leaves no motive row.
 * @param {CrewRow[]} roles
 * @param {"rowers" | "sailors"} other the bench that does not drive her
 */
function rowsBut(roles, other) {
  const rows = roles.filter((r) => r.key !== other);
  return rows.some((r) => r.motive && Number(r.required) > 0) ? rows : roles;
}

/**
 * The share of her rowing speed the crew aboard allows: in proportion to the rowers missing (RR p. 322).
 * @param {CrewRow[]} roles
 * @returns {number}
 */
export const oarShare = (roles) => crewFraction(rowsBut(roles, "sailors"));

/**
 * The share of her sailing speed the crew aboard allows (RR p. 322). By `day`
 * she keeps it all down to the imported share of her sailors
 * (`sailCrew.sailDayCrew`), and below that falls in proportion to it. By
 * `night` she loses it over the hands above that share, and has none at it.
 * `even` is the page's other way: day and night alike, in proportion to the
 * sailors missing. It stands for all three while the share is not imported.
 * @param {CrewRow[]} roles
 * @param {"day" | "night" | "even"} [watch]
 * @returns {number}
 */
export function sailShare(roles, watch = "day") {
  const manned = crewFraction(rowsBut(roles, "rowers"));
  const spare = Number(optTable(VOYAGES_DOC, "sailCrew")?.sailDayCrew);
  if (watch === "even" || !(spare > 0 && spare < 1)) return manned;
  return watch === "night" ? Math.max(0, (manned - spare) / (1 - spare)) : Math.min(1, manned / spare);
}

/**
 * A sea vessel's speeds as they actually are right now.
 *
 * @param {object} vehicle the vehicle's `system` data
 * @param {object} [o]
 * @param {string} [o.wind] a key of WIND; omitted means moderate (the printed case)
 * @param {object[]} [o.roles] the EFFECTIVE crew rows (typed hands plus named
 *   attachments), when the caller can see the attached crew this arithmetic
 *   cannot; omitted, the typed rows stand
 * @returns {{oarSprint, oarCruise, oarSlow, sail, voyageOar, voyageSail, reasons: object[]}}
 *   A speed is null where a figure it stands on is not imported: the hunger
 *   rung a ticked crew is in (all of them), the stowed mast's cost (sprint and
 *   cruise).
 */
export function seaSpeeds(vehicle, { wind = "moderate", roles = null } = {}) {
  // The master mariner's rank (RR ch. 3) is the one the wind rules care about.
  const masterMariner = isMasterMariner(vehicle?.seafaringRank);
  const s = vehicle?.speeds ?? {};
  const key = WIND[wind] ? wind : "moderate";
  const w = WIND[key];
  const spec = windSpec(key);
  // No wind table imported: the wind neither helps nor hinders, and the one
  // tablesMissing reason says why the weather is not counting.
  const sailF = Number.isFinite(Number(spec?.sail)) ? Number(spec.sail) : 1;
  const oarF = Number.isFinite(Number(spec?.oar)) ? Number(spec.oar) : 1;
  const rows = roles ?? vehicle?.crew?.roles ?? [];
  const crew = oarShare(rows);
  const sailors = sailShare(rows);
  const cond = conditionMultiplier(vehicle?.condition);
  const reasons = [];
  if (crew < 1) reasons.push({ key: "shortCrew", factor: crew, appliesTo: "oar" });
  if (sailors < 1) reasons.push({ key: "shortSail", factor: sailors, appliesTo: "sail" });
  if (cond == null || cond < 1) reasons.push({ key: vehicle?.condition?.starving ? "starving" : "underfed", factor: cond });
  if (!spec) reasons.push({ key: "tablesMissing", factor: 1, missing: true });
  if (sailF !== 1) reasons.push({ key: `wind.${key}`, factor: sailF, appliesTo: "sail" });
  if (oarF !== 1) reasons.push({ key: `wind.${key}`, factor: oarF, appliesTo: "oar" });

  // A stowed mast leaves the rowers no room: a flat amount off sprint and
  // cruise rather than a multiplier, so it comes off before anything scales.
  const stow = vehicle?.mastStowed ? stowedMastFeet() : 0;
  const oar = (base) => (stow == null || cond == null ? null : Math.max(0, ((Number(base) || 0) - stow)) * crew * cond * oarF);
  const plain = (base) => (cond == null ? null : Math.max(0, Number(base) || 0) * crew * cond * oarF);

  // What tacking is worth is printed with the points of sail and read from
  // the same voyages document; without it a master mariner still MAY tack in
  // a strong wind (the permission is structural), with no rate to show.
  const tackFactor = Number(optTable(VOYAGES_DOC, "tacking")?.multiplier);

  return {
    oarSprint: round5(oar(s.oarSprint)),
    oarCruise: round5(oar(s.oarCruise)),
    oarSlow: round5(plain(s.oarSlow)),
    sail: cond == null ? null : round5((Number(s.sail) || 0) * sailors * cond * sailF),
    // Voyage speed under oar takes the rowers' shortfall; under sail, the sailors'.
    voyageOar: cond == null ? null : round1((Number(s.voyageOar) || 0) * crew * cond * oarF),
    voyageSail: cond == null ? null : round1((Number(s.voyageSail) || 0) * sailors * cond * sailF),
    reasons,
    becalmed: Boolean(spec) && sailF === 0,
    // Strong and worse forbid tacking to everyone EXCEPT a master mariner —
    // the difference between beating upwind slowly and not at all.
    canTack: !w.noTack || masterMariner,
    tackSpeed:
      w.noTack && masterMariner && Number.isFinite(tackFactor) && cond != null
        ? round5((Number(s.sail) || 0) * sailors * cond * tackFactor)
        : null,
    masterMariner,
  };
}

/**
 * A land vehicle's speed for the load it is carrying.
 *
 * The printed tiers are pairs of (load, speed) for a given team. The vehicle
 * moves at the speed of the FASTEST tier whose load it is still under; add
 * one more stone than a tier allows and it drops to the next, slower row;
 * exceed every tier and it does not move at all.
 *
 * @param {object} vehicle the vehicle's `system` data
 * @param {number|null} loadStone what is aboard right now; null where a body
 *   aboard has no known weight (`hold.mjs`), and the speed is then null too
 * @param {object} [ground] terrain/road/rain, for `travelMultiplier`
 * @param {object} [o]
 * @param {number} [o.pull] the team's real pull, when the caller can see the
 *   harnessed ATTACHMENTS this arithmetic cannot (occupants.mjs `draftPullOf`);
 *   omitted, only the abstract team rows count
 * @returns {{feetPerTurn, tier, overloaded, pull, reasons: object[]}}
 *   `feetPerTurn` is null where the load is unknown. A crew's hunger is not
 *   read: the page that prices it names oar and sail alone (RR p. 321).
 */
export function landSpeed(vehicle, loadStone = 0, ground = null, { pull: statedPull = null } = {}) {
  const pull = statedPull ?? draftPull(vehicle);
  const reasons = [];
  // Only the rows this team can actually pull are on the table.
  const usable = (vehicle?.speeds?.tiers ?? [])
    .filter((t) => (Number(t.team) || 0) <= pull + 1e-9)
    .sort((a, b) => (Number(b.feetPerTurn) || 0) - (Number(a.feetPerTurn) || 0));

  if (!pull) return { feetPerTurn: 0, tier: null, overloaded: false, pull, reasons: [{ key: "noTeam" }] };
  if (!usable.length) return { feetPerTurn: 0, tier: null, overloaded: false, pull, reasons: [{ key: "noTier" }] };

  // No row can be chosen for a load nobody could weigh.
  if (loadStone == null) return { feetPerTurn: null, tier: null, overloaded: false, pull, reasons: [] };

  // Fastest row whose load limit still covers what is aboard.
  const tier = usable.find((t) => loadStone <= (Number(t.maxLoadStone) || 0)) ?? null;
  if (!tier) {
    const heaviest = usable.reduce((m, t) => Math.max(m, Number(t.maxLoadStone) || 0), 0);
    return { feetPerTurn: 0, tier: null, overloaded: true, pull, reasons: [{ key: "overloaded", over: loadStone - heaviest }] };
  }
  if (usable[0] !== tier) reasons.push({ key: "heavyLoad", factor: (Number(tier.feetPerTurn) || 0) / (Number(usable[0].feetPerTurn) || 1) });

  // The ground, and whoever is holding the reins. Driving is worth nothing off
  // a road — it buys a better road, not better country.
  const terrain = ground
    ? travelMultiplier({ ...ground, driverProficient: Boolean(vehicle?.driverProficient) })
    : { multiplier: 1, parts: [] };
  // A ×1 factor is silence — except the NOTE parts (a washed-out road, the
  // tablesMissing line), which exist to say why something is not counting.
  // A note's ×1 is not a figure worth printing, so its factor goes out null.
  for (const p of terrain.parts) {
    if (p.factor !== 1 || p.note) {
      reasons.push({ key: p.key, factor: p.note && p.factor === 1 ? null : p.factor, ...(p.missing ? { missing: true } : {}) });
    }
  }

  return {
    feetPerTurn: round5((Number(tier.feetPerTurn) || 0) * terrain.multiplier),
    tier,
    overloaded: false,
    pull,
    terrain: terrain.multiplier,
    reasons,
  };
}

/**
 * What one animal of a draft kind pulls, in heavy-horse equivalents.
 *
 * The heavy horse IS the unit, so its own value is definitional and needs no
 * import. Every other rate is printed (RR ch. 4 states the substitutions) and
 * reads from the `travel` document's `draftEquivalents` table; unimported it
 * is null — an unpriced animal, never a guessed one.
 */
export function draftEquivalent(kind) {
  if (kind === "heavyHorse") return 1;
  const v = Number(optTable(TRAVEL_DOC, "draftEquivalents")?.[kind]);
  return Number.isFinite(v) && v >= 0 ? v : null;
}

/** Heavy-horse equivalents in harness, from plain data (no document needed). */
export function draftPull(vehicle, equivalents = null) {
  // A row stands for `count` animals of its kind — see the model. A row
  // with no count is one animal. A
  // kind the registry cannot price contributes nothing and is COUNTED as
  // unpriced, so a caller can say which animals it could not weigh.
  const rate = (kind) => (equivalents ? Number(equivalents[kind]) : draftEquivalent(kind));
  return (vehicle?.team?.animals ?? [])
    .filter((a) => a.pulling !== false)
    .reduce((sum, a) => {
      const per = rate(a.kind);
      return sum + (Number.isFinite(per) ? per : 0) * Math.max(1, Number(a.count) || 1);
    }, 0);
}

/**
 * Whether this vehicle can enter a terrain at all. Wheels need a road through
 * desert, mountains, forest and swamp; snow on the ground stops them
 * everywhere, and mud stops them off pavement (RR ch. 6). A vessel is not
 * asked, and neither is a carried vehicle — a palanquin goes where its
 * bearers walk.
 *
 * @param {object} [o]
 * @param {string|boolean} [o.road] a ROAD_KINDS key; `true` reads as earth
 * @param {string} [o.mud] the footing's mud state ("none"|"muddy"|"frozen")
 * @param {boolean} [o.snow] snow lies on the ground
 */
export function canEnter(vehicle, terrain, { road = false, mud = "none", snow = false } = {}) {
  if (vehicle?.kind !== "land") return { ok: true };
  if (vehicle?.carriage && vehicle.carriage !== "pulled") return { ok: true };
  if (snow) return { ok: false, reason: "snowbound" };
  const roadKind = road === true ? "earth" : road;
  if (mud === "muddy" && roadKind !== "paved") return { ok: false, reason: "mudBound" };
  const gated = Boolean(TERRAIN[String(terrain)]?.wheelsNeedRoad);
  if (gated && (!roadKind || roadKind === "none")) return { ok: false, reason: "needsRoad" };
  return { ok: true };
}

/**
 * Cargo left, in stone, once passengers have taken their share. An unnamed
 * passenger rides at the vessel's own typed rate, else the imported general
 * berth — and the same rate runs the other way, so a vessel may carry that
 * much more for each crew member it does without.
 */
export function cargoRemaining(vehicle, loadStone = 0, namedStone = 0) {
  const cap = Number(vehicle?.cargo?.capacityStone) || 0;
  const per = Number(vehicle?.cargo?.passengerStone) || Number(optTable(VOYAGES_DOC, "berth")?.stone) || 0;
  // Unnamed passengers cost the book's flat berth; named ones cost what they
  // actually cost, which the caller has already weighed.
  const riders = (Number(vehicle?.cargo?.passengers) || 0) * per + Math.max(0, Number(namedStone) || 0);
  return { capacity: cap, used: loadStone + riders, free: cap - loadStone - riders, passengerStone: riders };
}

/* Speeds in feet are always printed in fives; miles per day in whole numbers. */
const round5 = (n) => (n == null ? null : Math.max(0, Math.round(n / 5) * 5));
const round1 = (n) => (n == null ? null : Math.max(0, Math.round(n)));
