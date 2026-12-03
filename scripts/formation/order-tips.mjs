/* global game */
/**
 * The Order tab's tooltips: each figure on a member's row, the dark-sight chip,
 * the train's pace and station counts and a stack's body count say where they
 * came from, as the named parts with this party's own numbers and the page
 * that prints the procedure. Strings are assembled at render and reach the
 * template as `data-tooltip-text`. A figure with nothing imported behind it
 * carries the page reference alone.
 */
import { makeLoc } from "../lib/util.mjs";
import { VISION_MODES, senseCite } from "../lib/senses.mjs";
import { rideLabel, rideOf } from "./conveyance.mjs";
import { encumbranceOf, holdsColumn } from "./formation-model.mjs";
import { isMonsterChassis } from "../lib/actor-read.mjs";

const say = makeLoc("ACKS-FORMATION");
const loc = (key, data) => say(`app.orderTip.${key}`, data);

/** The carrier's row of `carriedLoad` for this member, or null where they carry none of the downed. */
export function loadedCarrier(load, member, actor) {
  if (!load.down.length || !member.roles?.includes("carrier")) return null;
  return load.carriers.find((c) => c.actor?.id === actor?.id) ?? null;
}

/**
 * A member's encumbrance as the row shows it, `enc`, and the parts a Carrier's
 * loaded figure is made of (`carried`, null otherwise). A monster's sheet holds
 * no encumbrance figure: its base is the load the party's reading counted.
 * @param {object|null} carrier `loadedCarrier`'s row
 */
export function encFigureOf(actor, carrier, load) {
  const base = actor?.system?.encumbrance ? encumbranceOf(actor) : "—";
  if (!carrier) return { enc: base, carried: null };
  const own = isMonsterChassis(actor) ? carrier.baseEnc ?? "—" : base;
  const eff = carrier.effEnc ?? "—";
  return { enc: `${own}→${eff}`, carried: { base: own, eff, share: load.sharePerCarrier } };
}

/**
 * A member's speed figure: the ride that gives it (a casualty nobody carries
 * is "down", at nothing) and, for a Carrier hauling the downed, the share
 * they bear.
 * @returns {string}
 */
export function speedTip(formation, member, actor, load, feet) {
  const how = holdsColumn(actor, member, load) ? say("conveyance.held.casualty") : rideLabel(rideOf(formation, member, actor, load));
  const parts = [loc("speed", { feet, how })];
  if (loadedCarrier(load, member, actor) && load.sharePerCarrier != null) {
    parts.push(loc("speedShare", { share: load.sharePerCarrier }));
  }
  return loc("withCite", { parts: parts.join(" · "), cite: loc("citeExploration") });
}

/**
 * A member's encumbrance figure, `enc` over `max` as the row shows them: the
 * sheet's own count, or for a Carrier hauling the downed the base and the share
 * that make the loaded figure.
 * @param {{base: string|number, eff: string|number, share: number}|null} carried
 */
export function encTip(enc, max, carried) {
  if (!carried) return loc("enc", { enc, max });
  const parts = loc("encCarried", { base: carried.base, share: carried.share ?? "—", eff: carried.eff, max });
  return loc("withCite", { parts, cite: loc("citeCarried") });
}

/**
 * The dark-sight chip's source: the stat line's own reach, or the senses table
 * with the page it was read from; a dark sense whose reach is not imported
 * says so with the page of its kind alone.
 * @param {object} sight a `senseProfile` read
 */
export function darkSightTip(sight) {
  const kind = sight.visionMode === VISION_MODES.SHADOWY ? "shadowy" : "lightless";
  if (sight.sightRange == null) return loc("darkUnread", { cite: game.i18n.localize(`ACKS-CHARACTER.vision.${kind}Page`) });
  if (sight.rangeSource === "stat") return loc("darkStat", { feet: sight.sightRange });
  if (sight.rangeSource === "table") {
    return loc("darkTable", { feet: sight.sightRange, cite: senseCite(kind) ?? game.i18n.localize(`ACKS-CHARACTER.vision.${kind}Page`) });
  }
  return loc("darkRead", { feet: sight.sightRange });
}

/**
 * A carrier's pace in the train: a vehicle's by the load it bears against its
 * own tiers, any other carrier's its own speed.
 * @param {number|null} feet the pace, null where none answers
 * @param {number|null} load a vehicle's whole load, null for any other carrier
 */
export function trainPaceTip(name, feet, load) {
  if (typeof feet !== "number") return loc("trainNoPace", { name });
  if (load == null) return loc("trainPaceOwn", { name, feet });
  return loc("trainPaceLoad", { name, feet, load: Math.round(load * 10) / 10, cite: loc("citeVehicle") });
}

/** The train row's station counts: what each figure is, with its parts. */
export const trainStationsTip = (summary) => loc("trainStations", { summary });

/**
 * A stack's body count: the bodies each of its stacks and the groups inside it
 * hold, which add to the figure on its badge.
 * @param {{label: string, current: number}[]} parts `treeTotals(...).parts`
 */
export function stackTip(bodies, parts) {
  const listed = parts.filter((p) => p.current > 0).map((p) => `${p.label || "—"} ${p.current}`);
  return loc("stack", { bodies, parts: listed.join(" · ") });
}
