/**
 * The stations of a vehicle: who is in what role, seat by seat. A vehicle's
 * people are STATIONS it defines itself — a driver's seat, a rowers' bench,
 * officer seats, a team, passenger berths — derived from the vehicle's data
 * plus the occupant list. Pure derivation over plain objects; labels return
 * as KEYS for the view layer.
 *
 * Counting rule, everywhere: a typed count is the UNNAMED complement, and
 * named occupants ADD to it. See docs/vehicles/DECISIONS.md, "Stations:
 * typed counts are the unnamed complement; named add."
 */
import { complementMeans } from "./berths.mjs";
import { ENGINE_CREW, engineFigures, servesAsEngine } from "./engine.mjs";
import { VOYAGES_DOC } from "./vehicle-speed.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";
import { optTable } from "../lib/tables.mjs";

/** Officer seats a vessel always offers, and the station each assigns. */
export const OFFICER_STATIONS = Object.freeze(["captain", "navigator"]);

/** How many empty seats a group renders before collapsing to a number. */
const MAX_EMPTY_SLOTS = 12;

/**
 * What one unproficient body is worth at a motive bench against a proficient
 * hand's one (RR ch. 7). The page prices it as the crew each counts MISSING,
 * read from the imported `voyages` document; null until imported.
 */
export function unproficientHand() {
  const missing = Number(optTable(VOYAGES_DOC, "crew")?.unproficientMissing);
  return Number.isFinite(missing) && missing >= 0 && missing <= 1 ? 1 - missing : null;
}

const num = (v) => Number(v) || 0;

/** Heads in a list of occupants: a stack counts every body it stands for. */
const headsOf = (list) => list.reduce((n, o) => n + Math.max(0, o.bodies ?? 1), 0);

/**
 * Hands a list of crew rows is worth at a motive bench: a proficient body is
 * one, an unproficient one (`proficient === false`) is worth `weight`, and a
 * row that does not say counts whole. With no weight — the voyage tables
 * unimported — every body counts whole.
 */
export const handsOf = (list, weight = unproficientHand()) =>
  list.reduce((n, o) => n + Math.max(0, o.bodies ?? 1) * (o.proficient === false && weight != null ? weight : 1), 0);

/**
 * The station groups of one vehicle, in the order a sheet shows them.
 *
 * @param {object} sys the vehicle's `system` data
 * @param {object[]} occupants occupants.mjs rows: {uuid, name, img, role,
 *   station, kind, stone, qualified}
 * @param {object} [o]
 * @param {number} [o.pull] the team's whole pull (abstract + attached), HHE
 * @returns {object[]} groups: {key, labelKey?, labelText?, station, role,
 *   counts, required, filled, named, unnamed, emptySlots, short, singleton,
 *   consequenceKey?, pull?, abstract?, stepper? (the field its unnamed count writes)}
 */
export function stationsFor(sys, occupants = [], { pull = null } = {}) {
  const by = (role, station = undefined) =>
    occupants.filter((o) => o.role === role && (station === undefined || (o.station ?? null) === station));
  if (servesAsEngine(sys)) return [engineStation(sys, occupants)];
  return sys?.kind === "sea" ? seaStations(sys, occupants, by) : landStations(sys, occupants, by, pull);
}

/**
 * The one group of a piece of artillery: everyone who serves it, against the smallest crew that can shoot it.
 * @param {import("./engine.mjs").EngineSystem} sys
 * @param {{role: string, bodies?: number}[]} occupants
 */
function engineStation(sys, occupants) {
  const named = occupants.filter(({ role }) => role === "crew");
  const unnamed = sys.engine?.hands ?? 0;
  const filled = unnamed + named.reduce((sum, { bodies = 1 }) => sum + bodies, 0);
  const least = Math.min(...engineFigures({ system: sys }).steps.map(({ crew }) => crew ?? Infinity));
  const required = Number.isFinite(least) ? least : null;
  return {
    key: ENGINE_CREW,
    labelKey: "ACKS-VEHICLES.bucket.crew",
    station: ENGINE_CREW,
    role: "crew",
    counts: "people",
    stepper: "system.engine.hands",
    required,
    filled,
    named,
    unnamed,
    emptySlots: Math.min(MAX_EMPTY_SLOTS, Math.max(0, (required ?? 0) - filled)),
    short: required !== null && filled < required,
    singleton: false,
  };
}

function landStations(sys, occupants, by, pull) {
  const groups = [];

  // The team is counted in heavy-horse equivalents, not heads: an animal's
  // pull varies by kind, so it renders as a pull fraction against the build
  // requirement rather than as seats.
  const abstract = (sys?.team?.animals ?? []).map((a, index) => ({ ...a, index }));
  groups.push({
    key: "team",
    labelKey: "ACKS-VEHICLES.bucket.draft",
    station: "team",
    role: "draft",
    counts: "pull",
    required: num(sys?.team?.required) || null,
    filled: pull ?? null,
    named: by("draft"),
    abstract,
    unnamed: abstract.reduce((s, a) => s + Math.max(1, num(a.count)), 0),
    emptySlots: 0,
    short: num(sys?.team?.required) > 0 && pull != null && pull < num(sys.team.required),
    singleton: false,
  });

  // The printed complement: one driver's seat, or the whole complement when
  // the column means warriors or passengers (the howdah rule). Named crew
  // occupants sit here whatever their station says — a land vehicle has one
  // complement, not a roster of roles.
  const means = complementMeans(sys);
  const crew = by("crew");
  const crewHeads = headsOf(crew);
  const driverSeat = means === "driver";
  groups.push({
    key: "complement",
    labelKey: `ACKS-VEHICLES.bucket.${means}`,
    station: "driver",
    role: "crew",
    counts: "people",
    required: driverSeat ? 1 : null,
    filled: crewHeads,
    named: crew,
    unnamed: 0,
    emptySlots: driverSeat ? Math.max(0, 1 - crewHeads) : 0,
    short: false,
    singleton: driverSeat,
  });

  groups.push(passengerGroup(sys, by));
  return groups;
}

function seaStations(sys, occupants, by) {
  const groups = [];
  const weight = unproficientHand();

  // One group per printed crew role. The typed `aboard` is the UNNAMED hands;
  // named crew attach with the row's key as their station and add to it.
  for (const [index, row] of (sys?.crew?.roles ?? []).entries()) {
    const station = stationKeyOf(row, index);
    const named = by("crew", station);
    const unnamed = num(row.aboard);
    const filled = unnamed + headsOf(named);
    const required = num(row.required);
    const motive = row.motive !== false;
    groups.push({
      key: `role:${station}`,
      labelText: row.label || row.key || "",
      station,
      role: "crew",
      counts: "people",
      index,
      motive,
      required: required || null,
      filled,
      // What the bench is worth once unproficient bodies are weighed, the
      // way `effectiveCrewRoles` weighs them (which also adds the officers
      // to the sailors' row; this group counts its own seats only).
      effective: motive ? unnamed + handsOf(named, weight) : filled,
      // Unproficient hands at this bench that nothing could weigh.
      unweighed: motive && weight == null && named.some((o) => o.proficient === false),
      named,
      unnamed,
      emptySlots: Math.min(MAX_EMPTY_SLOTS, Math.max(0, required - filled)),
      short: row.motive !== false && required > 0 && filled < required,
      singleton: false,
    });
  }

  // Officer seats: always offered, one each, with the rules consequence of an
  // empty seat stated where the emptiness is shown.
  for (const officer of OFFICER_STATIONS) {
    const named = by("crew", officer);
    const heads = headsOf(named);
    groups.push({
      key: officer,
      labelKey: `ACKS-VEHICLES.station.${officer}`,
      station: officer,
      role: "crew",
      counts: "people",
      required: 1,
      filled: heads,
      named,
      unnamed: 0,
      emptySlots: heads ? 0 : 1,
      short: false,
      singleton: true,
      consequenceKey: heads ? null : `ACKS-VEHICLES.station.${officer}Empty`,
    });
  }

  groups.push(passengerGroup(sys, by));
  return groups;
}

function passengerGroup(sys, by) {
  const named = by("passenger");
  const unnamed = Math.max(0, num(sys?.cargo?.passengers));
  return {
    key: "passengers",
    labelKey: "ACKS-VEHICLES.bucket.passengers",
    station: null,
    role: "passenger",
    counts: "people",
    required: null,
    filled: headsOf(named) + unnamed,
    named,
    unnamed,
    emptySlots: 0,
    short: false,
    singleton: false,
  };
}

/**
 * The station a crew row assigns: its key, else its label slugged, else its
 * index — stable enough to survive a re-label, honest when nothing is typed.
 */
export function stationKeyOf(row, index) {
  const key = (row?.key ?? "").trim();
  if (key) return key;
  const slug = (row?.label ?? "").trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "");
  return slug || `role-${index}`;
}

/**
 * Give each named crew row that has no key the one its name answers to, so a later re-label keeps its named crew.
 * @typedef {{key?: string, label?: string}} CrewFormRow
 * @typedef {{crew?: {roles?: CrewFormRow[] | Record<string, CrewFormRow>}}} CrewForm
 * @param {CrewForm | undefined} system what a form writes, changed in place
 */
export function keyCrewRows(system) {
  for (const [index, row] of /** @type {CrewFormRow[]} */ (rowsOf(system?.crew?.roles)).entries()) if (!row.key?.trim() && row.label?.trim()) row.key = String(stationKeyOf(row, index));
}

/**
 * The effective crew rows: the typed unnamed hands plus the named crew at each
 * station — the rows `crewFraction` and the speed derivations should see, so
 * a named rower is a rower and not decoration. Officers count as SAILORS
 * toward the complement (RR ch. 7: navigators, captains and master mariners
 * are sailors, never rowers), so a named officer adds to the `sailors` row
 * where one exists and to nothing otherwise.
 *
 * At a motive row `aboard` is the hands the bench is WORTH — an unproficient
 * body counts for `unproficientHand()`, or whole while that is unimported —
 * while `heads` counts every body, which is what a repair gang or a berth
 * asks. The typed hands are hired mariners and count whole.
 */
export function effectiveCrewRoles(sys, occupants = []) {
  const roles = sys?.crew?.roles ?? [];
  const officers = occupants.filter((o) => o.role === "crew" && OFFICER_STATIONS.includes(o.station));
  const weight = unproficientHand();
  return roles.map((row, index) => {
    const station = stationKeyOf(row, index);
    const named = occupants.filter((o) => o.role === "crew" && o.station === station);
    if (station === "sailors") named.push(...officers);
    const worth = row.motive === false ? headsOf(named) : handsOf(named, weight);
    return { ...row, aboard: num(row.aboard) + worth, heads: num(row.aboard) + headsOf(named) };
  });
}
