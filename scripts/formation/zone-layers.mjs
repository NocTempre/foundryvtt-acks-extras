/**
 * Overlapping encounter zones composed into one answer, field by field.
 *
 * A party can stand in several zones at once — a wood drawn over a whole
 * valley and a hollow drawn inside it. Each field is answered by the SMALLEST
 * zone that states it, so a narrow zone refines a wide one without having to
 * repeat what the wide one already says. A zero or an empty value states
 * nothing and leaves the field to the next zone out. Two zones of equal area
 * are taken in the order given, first first.
 *
 * Pure: areas and fields in, the composed fields and their sources out. The
 * Foundry side (which regions, how large) is `lib/regions.mjs` and
 * `encounter-zone.mjs`.
 */

/**
 * The fields a zone composes, each at the value that states nothing: what a
 * party standing in no zone reads.
 */
export const ZONE_FIELD_DEFAULTS = Object.freeze({
  tableUuid: "",
  encounterTarget: 0,
  journeyCadence: "",
  dayThrows: 0,
  nightThrows: 0,
});

/**
 * The fields a delve or a city composes: the throw's interval and target, the
 * table it draws from or the place a hit names, the cadence (`entry` throws on
 * crossing in) and the floor's level. A journey reads its own five
 * (`ZONE_FIELD_DEFAULTS`) and never the interval, the place or the level.
 */
export const DELVE_ZONE_DEFAULTS = Object.freeze({
  tableUuid: "",
  placeUuid: "",
  encounterEvery: 0,
  encounterTarget: 0,
  journeyCadence: "",
  dungeonLevel: 0,
});

/**
 * The one field the day's miles compose: the multiplier a zone states for
 * them. Composed apart from the throws' fields, so a zone that states only a
 * factor is not credited with a throw it never shaped.
 */
export const TRAVEL_ZONE_DEFAULTS = Object.freeze({ travelFactor: 0 });

/**
 * What the ground of a zone does besides: how far a body is seen on it, and
 * whether a party resting there is found. A ticked `restSafe` reads as 1.
 */
export const GROUND_ZONE_DEFAULTS = Object.freeze({ sightFactor: 0, restSafe: 0 });

/**
 * Every key of a zone's behavior that a layer carries, so a layer holds a
 * plain object of known keys and never a spread of the live data model.
 * `encounterTargetNight` is read by `atHour` and is never composed.
 */
export const ZONE_LAYER_KEYS = Object.freeze([
  ...new Set([...Object.keys(ZONE_FIELD_DEFAULTS), ...Object.keys(DELVE_ZONE_DEFAULTS), ...Object.keys(TRAVEL_ZONE_DEFAULTS), ...Object.keys(GROUND_ZONE_DEFAULTS), "encounterTargetNight", "noRoll", "tableRows"]),
]);

/** Whether a field's value says anything: a non-zero number for a number field, a non-blank string otherwise. */
const states = (defaults, key, value) =>
  typeof defaults[key] === "number"
    ? Number.isFinite(Number(value)) && Number(value) !== 0
    : typeof value === "string" && value.trim() !== "";

/**
 * The area enclosed by one closed ring of `[x, y, x, y, …]` points, by the
 * shoelace sum. Always positive, whichever way the ring winds; a ring of
 * fewer than three points encloses nothing.
 */
export function polygonArea(ring) {
  const pts = Array.isArray(ring) ? ring : [];
  const n = Math.floor(pts.length / 2);
  if (n < 3) return 0;
  let twice = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    twice += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1];
  }
  const area = Math.abs(twice) / 2;
  return Number.isFinite(area) ? area : 0;
}

/** The layers smallest first, as `{layer, index, area}`: the order every composition reads them in. */
function ranked(layers) {
  return (Array.isArray(layers) ? layers : [])
    .map((layer, index) => ({ layer, index, area: Number.isFinite(Number(layer?.area)) ? Number(layer.area) : Infinity }))
    .sort((a, b) => a.area - b.area || a.index - b.index);
}

/**
 * Compose stacked zones. Each layer is `{area, fields, …}`; anything else a
 * layer carries (its region, its behaviour) rides along untouched so the
 * caller can name what answered.
 *
 * @param {Array<{area: number, fields: object}>} layers  in document order
 * @param {Record<string, number|string>} [defaults]  the fields to compose and
 *   the value of each that states nothing; a number default makes a number field
 * @returns {{fields: object, sources: object}} `fields` holds every key of
 *   `defaults`, each the smallest stating layer's value or the default;
 *   `sources` maps each key to the layer that supplied it, or null.
 *   A layer whose area is not a finite number sorts after every measured one.
 */
export function composeZones(layers = [], defaults = ZONE_FIELD_DEFAULTS) {
  const ordered = ranked(layers);
  const fields = { ...defaults };
  const sources = Object.fromEntries(Object.keys(defaults).map((key) => [key, null]));
  for (const key of Object.keys(defaults)) {
    const hit = ordered.find(({ layer }) => states(defaults, key, layer?.fields?.[key]));
    if (!hit) continue;
    const value = hit.layer.fields[key];
    fields[key] = typeof defaults[key] === "number" ? Number(value) : String(value).trim();
    sources[key] = hit.layer;
  }
  return { fields, sources };
}

/**
 * The distinct layers that supplied any field of a composition, in the order
 * of `ZONE_FIELD_DEFAULTS`.
 */
export function sourceLayers(composed) {
  const out = [];
  for (const layer of Object.values(composed?.sources ?? {})) {
    if (layer && !out.includes(layer)) out.push(layer);
  }
  return out;
}

/**
 * The layers with each one's target read at the hour: after dark a layer that
 * states a night figure throws on it, and a layer that states none keeps its
 * day figure. Each layer is collapsed BEFORE composing, so an outer zone's
 * night figure never beats an inner zone's day figure. A layer whose target
 * does not change is returned as it was.
 *
 * @param {Array<{fields: object}>} layers
 * @param {{night?: boolean}} [o]
 */
export function atHour(layers, { night = false } = {}) {
  return (Array.isArray(layers) ? layers : []).map((layer) => {
    const own = Number(layer?.fields?.encounterTarget) || 0;
    const after = Number(layer?.fields?.encounterTargetNight) || 0;
    const target = night && after ? after : own;
    return target === own ? layer : { ...layer, fields: { ...layer.fields, encounterTarget: target } };
  });
}

/** `entry` and everything smaller than it (an equal zone first in the order counts as smaller), in composition order. */
export function atOrInside(layers, entry) {
  const order = ranked(layers);
  const at = order.findIndex((r) => r.layer === entry);
  return at === -1 ? [] : order.slice(0, at + 1).map((r) => r.layer);
}

/** `entry` and everything larger than it, smallest first: what an entry throw composes from, never a zone inside the one entered. */
export function outwardFrom(layers, entry) {
  const order = ranked(layers);
  const at = order.findIndex((r) => r.layer === entry);
  return at === -1 ? [] : order.slice(at).map((r) => r.layer);
}

/**
 * Which zones a move entered, from region ids: those the clock did not hold
 * that the party now stands in or a segment of the path touched, and those it
 * held that the path left and came back into (`entering`: an ENTER segment).
 *
 * @param {object} o
 * @param {string[]} [o.before]  the ids `clock.zoneIds` holds
 * @param {string[]} [o.standing]  the ids the party stands in after the move
 * @param {string[]} [o.touched]  the ids any segment of the path was inside
 * @param {string[]} [o.entering]  the ids the path crossed into
 * @returns {string[]} each id once
 */
export function enteredZones({ before = [], standing = [], touched = [], entering = [] } = {}) {
  const held = new Set(before);
  const out = [];
  for (const id of [...standing, ...touched, ...entering]) {
    if (out.includes(id)) continue;
    const entered = held.has(id) ? entering.includes(id) : true;
    if (entered) out.push(id);
  }
  return out;
}

/**
 * Of the zones entered together, the ones that throw: a zone throws unless a
 * smaller one entered with it already held the point it was crossed into, so
 * nested rooms entered at once throw once, in the smaller.
 *
 * @param {string[]} entered  ids, smallest first
 * @param {(id: string) => string[]} heldAt  the ids of the zones over the point `id` was crossed into
 * @returns {string[]}
 */
export function entryThrowers(entered, heldAt) {
  return entered.filter((id, i) => entered.slice(0, i).every((smaller) => !heldAt(id).includes(smaller)));
}

/**
 * The zone that answers a hit: the smallest layer stating a table or a place.
 * One zone that states both draws the list and names the place; a zone that
 * states only a place draws nothing, and a larger zone's table is not drawn
 * under it. A zone marked "No roll" answers with `noRoll`, and no larger zone's
 * table stands under it either; a zone with an empty table says nothing.
 * `rows` is what the answering zone assigned of its table (`lib/table-walk.mjs`).
 * `places` false leaves the places out, as a journey does.
 *
 * @param {object[]} layers
 * @param {{places?: boolean}} [o]
 * @returns {{layer: object, tableUuid: string, placeUuid: string, noRoll: boolean, rows: string}|null}
 */
export function zoneAnswers(layers, { places = true } = {}) {
  for (const ranking of ranked(layers)) {
    const { layer } = /** @type {{layer: {fields: Record<string, unknown>}}} */ (ranking);
    const { fields } = layer;
    if (fields["noRoll"] === true) return { layer, tableUuid: "", placeUuid: "", noRoll: true, rows: "" };
    const uuidOf = (/** @type {string} */ key) => {
      const held = fields[key];
      return typeof held === "string" ? held.trim() : "";
    };
    const [tableUuid, placeUuid] = [uuidOf("tableUuid"), places ? uuidOf("placeUuid") : ""];
    if (tableUuid || placeUuid) return { layer, tableUuid, placeUuid, noRoll: false, rows: typeof fields["tableRows"] === "string" ? fields["tableRows"] : "" };
  }
  return null;
}

/**
 * The entry cadence the layers compose to. `entry` is the zone that states
 * `entry` as the smallest to state a cadence; `only` is whether the throws on
 * an interval stop there: they do unless a zone at or inside the entry zone
 * states an interval of its own.
 *
 * @returns {{entry: object|null, only: boolean}}
 */
export function entryCadence(layers) {
  const entry = composeZones(layers, DELVE_ZONE_DEFAULTS).sources.journeyCadence;
  if (!entry || entry.fields.journeyCadence !== "entry") return { entry: null, only: false };
  const inside = composeZones(atOrInside(layers, entry), DELVE_ZONE_DEFAULTS);
  return { entry, only: !inside.sources.encounterEvery };
}

/**
 * A point inside a closed ring of `[x, y, …]`: the middle of the widest stretch
 * the ring covers on a line across it. Null for a ring that encloses nothing.
 * @param {number[]} ring
 * @returns {{x: number, y: number} | null}
 */
export function insidePoint(ring) {
  const corners = Array.from({ length: ring.length / 2 }, (_, i) => ({ x: Number(ring[i * 2]), y: Number(ring[i * 2 + 1]) }));
  const heights = [...new Set(corners.map(({ y }) => y))].toSorted((a, b) => a - b);
  let best = null;
  let widest = 0;
  for (const [n, top] of heights.slice(0, -1).entries()) {
    const y = (top + Number(heights[n + 1])) / 2;
    const crossed = corners.flatMap((a, i) => {
      const b = corners[(i + 1) % corners.length] ?? a;
      return (a.y > y) === (b.y > y) ? [] : [a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)];
    }).toSorted((a, b) => a - b);
    for (let i = 0; i + 1 < crossed.length; i += 2) {
      const [from, to] = [Number(crossed[i]), Number(crossed[i + 1])];
      if (to - from > widest) {
        widest = to - from;
        best = { x: (from + to) / 2, y };
      }
    }
  }
  return best;
}
