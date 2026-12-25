// @ts-check
/**
 * Who a creature is on a land vehicle in a fight, and the cover the vehicle
 * gives those riding in it (RR pp. 151-152, 309).
 *
 * The part is read from the attachment: harness is a transporter, and so is a
 * hand-carried vehicle's crew, its bearers. A crew member at a non-motive
 * station (a chariot's warriors) rides as a passenger does.
 *
 * The cover's figures are the vehicle's own fields; a blank one takes the
 * imported figure of the kind of vehicle it is built as.
 */
import { VEHICLE_TYPE } from "./constants.mjs";
import { complementMeans } from "./berths.mjs";
import { stationKeyOf } from "./stations.mjs";
import { attachedTo, attachmentOf, carrierOf } from "../lib/attachment.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";

/** @typedef {"driver" | "passenger" | "transporter"} VehiclePart */

/** @typedef {"pulled" | "handCarried" | "backCarried"} Carriage */

/** @typedef {{kind?: string, ac?: number | null, blast?: number | null, sides?: CoverSides}} CoverFields */

/** @typedef {"all" | "front"} CoverSides  every side, or all but the rear */

/**
 * The fields of a vehicle this file reads.
 * @typedef {object} VehicleSystem
 * @property {string} kind
 * @property {Carriage} [carriage]
 * @property {{means?: string, roles?: {key?: string, label?: string, motive?: boolean}[]}} [crew]
 * @property {CoverFields} [cover]
 */

/** @typedef {{vehicle: Actor.Implementation, part: VehiclePart, carriage: Carriage}} Aboard */

/** The registry document and table of the imported cover, a record for each kind. */
const COVER_DOC = "equipment";
const COVER_TABLE = "vehicleCover";

/**
 * The kinds of vehicle whose cover the book states, and whether each is open behind.
 * @type {Readonly<Record<string, {label: string, sides: CoverSides}>>}
 */
export const COVER_KINDS = Object.freeze({
  heavyChariot: { label: "ACKS-VEHICLES.cover.kind.heavyChariot", sides: "front" },
  mediumChariot: { label: "ACKS-VEHICLES.cover.kind.mediumChariot", sides: "front" },
  howdahHuge: { label: "ACKS-VEHICLES.cover.kind.howdahHuge", sides: "all" },
  howdahGigantic: { label: "ACKS-VEHICLES.cover.kind.howdahGigantic", sides: "all" },
  howdahColossal: { label: "ACKS-VEHICLES.cover.kind.howdahColossal", sides: "all" },
  mediumPalanquin: { label: "ACKS-VEHICLES.cover.kind.mediumPalanquin", sides: "all" },
});

/** The sides a vehicle's cover reaches: every one, or all but the rear. */
export const COVER_SIDES = Object.freeze({
  all: { label: "ACKS-VEHICLES.cover.sides.all" },
  front: { label: "ACKS-VEHICLES.cover.sides.front" },
});

/**
 * A vehicle's data as this file reads it.
 * @param {{system: unknown}} vehicle
 * @returns {VehicleSystem}
 */
const systemOf = (vehicle) => /** @type {VehicleSystem} */ (vehicle.system);

/**
 * What an occupant is to a vehicle, or null for one stowed as cargo.
 * @param {VehicleSystem} system
 * @param {{role: string, station: string | null}} seat
 * @returns {VehiclePart | null}
 */
function partIn(system, { role, station }) {
  if (role === "draft") return "transporter";
  if (role === "passenger") return "passenger";
  if (role !== "crew") return null;
  if (system.carriage === "handCarried") return "transporter";
  if (complementMeans(system) === "passengers") return "passenger";
  const row = (system.crew?.roles ?? []).find((each, index) => stationKeyOf(each, index) === station);
  return row?.motive === false ? "passenger" : "driver";
}

/**
 * @param {Actor.Implementation | null} actor
 * @returns {actor is Actor.Implementation}
 */
const isVehicle = (actor) => actor !== null && String(actor.type) === VEHICLE_TYPE;

/**
 * The land vehicle a creature drives, rides in or moves, and its part there; null for anyone else.
 * @param {Actor.Implementation | null} actor
 * @returns {Aboard | null}
 */
export function aboardOf(actor) {
  const seat = attachmentOf(actor);
  const vehicle = seat ? carrierOf(actor) : null;
  if (!seat || !isVehicle(vehicle)) return null;
  const system = systemOf(vehicle);
  const part = system.kind === "land" ? partIn(system, seat) : null;
  return part && { vehicle, part, carriage: system.carriage ?? "pulled" };
}

/**
 * Everyone riding in a vehicle: its driver and passengers, not those who move it.
 * @param {Actor.Implementation} vehicle
 * @returns {Actor.Implementation[]}
 */
export const ridingIn = (vehicle) => attachedTo(vehicle).filter((actor) => {
  const seat = aboardOf(actor);
  return seat !== null && seat.part !== "transporter";
});

/**
 * Load the imported cover, before a read that must not see it missing.
 * @returns {Promise<void>}
 */
export const coverReady = () => ensure(COVER_DOC, [COVER_TABLE]);

/**
 * The imported cover of the kind a vehicle is built as, each figure null where there is none.
 * @param {CoverFields | undefined} cover
 * @returns {{ac: number | null, blast: number | null}}
 */
export function printedCover(cover) {
  const rows = /** @type {Record<string, {ac?: unknown, blast?: unknown} | undefined> | null} */ (optTable(COVER_DOC, COVER_TABLE) ?? null);
  const row = cover?.kind ? rows?.[cover.kind] : undefined;
  return { ac: numOrNull(row?.ac), blast: numOrNull(row?.blast) };
}

/**
 * The sides a vehicle's cover reaches: its own say, else its kind's.
 * @param {CoverFields | undefined} cover
 * @returns {CoverSides}
 */
export function coverSides(cover) {
  if (cover?.sides) return cover.sides;
  return COVER_KINDS[cover?.kind ?? ""]?.sides ?? "all";
}

/**
 * A vehicle's cover fields.
 * @param {{system: unknown}} vehicle
 * @returns {CoverFields | undefined}
 */
export const coverFieldsOf = (vehicle) => systemOf(vehicle).cover;

/**
 * What a vehicle gives those riding in it: its own figures, a blank one the imported one.
 * @param {{system: unknown}} vehicle
 * @returns {{ac: number, blast: number, sides: CoverSides}}
 */
export function coverOf(vehicle) {
  const cover = coverFieldsOf(vehicle);
  const printed = printedCover(cover);
  return { ac: cover?.ac ?? printed.ac ?? 0, blast: cover?.blast ?? printed.blast ?? 0, sides: coverSides(cover) };
}
