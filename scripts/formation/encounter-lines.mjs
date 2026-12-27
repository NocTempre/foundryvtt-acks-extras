// @ts-check
/* global fromUuid, fromUuidSync */
/**
 * What a wandering encounter met, as lines a Judge can put somewhere: each
 * creature a throw named, with its count thrown. The lines stand on the throw's
 * card and in the party's Sightings until a press keeps them on the roster of the
 * place the party stood in, or puts them on the map, hidden; nothing is made
 * before that. The card carries them as `flags["acks-extras"].met` and the
 * Judge-only sighting as `data.met`. The presses are `encounter-lines-run.mjs`,
 * apart because they load the group's documents, which a throw does not need.
 */
import { placesAround } from "../location/places-around.mjs";
import { isCreatureStack } from "../lib/group-encounter-logic.mjs";
import { sceneTravelSystem } from "../battlemap/scene-setup.mjs";
import { automationOn } from "../lib/automations.mjs";
import { lairAt } from "../lib/lair-ground.mjs";
import { countDice, rollCount, throwLair } from "../lib/occupant-count.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { variantCreatures } from "../lib/template-variants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { namedCreatures } from "./creature-link.mjs";
import { tokenPoint, truePartyPoint } from "./zones.mjs";

/** The lang root of these lines' strings. */
export const MET_PREFIX = "ACKS-FORMATION.met";
const loc = makeLoc(MET_PREFIX);

/** The message flag that holds a card's lines. */
export const MET_FLAG = "met";

/** @typedef {{id: string}} Formation */
/** @typedef {{uuid: string, variant?: string, formula: string}} Named a creature a throw named, a template's variant by its key, with the count printed beside it */
/** @typedef {{uuid: string, variant: string, name: string, formula: string, count: number, lair: boolean}} MetLine `lair`: met in its lair */
/** @typedef {MetLine & {source: string, roll: import("../lib/occupant-count.mjs").CountRoll | null, lairText: string}} RolledLine `lairText`: the lair throw in words, "" for none */
/** @typedef {"kept" | "placed"} How */
/** @typedef {{lines: MetLine[], base: string, placeUuid: string, placeName: string, settled: {how: How, where: string} | null}} Met */
/** @typedef {{scene: Scene, point: {x: number, y: number}, elevation: number, level?: string}} PartyPoint */

/**
 * An actor read by its uuid, or null for one that is gone and for any other document.
 * @param {string} uuid
 * @returns {Promise<Actor | null>}
 */
export async function actorOf(uuid) {
  const doc = /** @type {unknown} */ (uuid ? await fromUuid(uuid).catch(() => null) : null);
  return isRecord(doc) && doc["documentName"] === "Actor" ? /** @type {Actor} */ (/** @type {unknown} */ (doc)) : null;
}

/**
 * The creatures drawn table results name: a document result is its own document, a text one is read for names.
 * @param {TableResult[]} results
 * @returns {Named[]}
 */
export function creaturesIn(results) {
  return results.flatMap((r) => {
    if (r.documentUuid) return [{ uuid: r.documentUuid, formula: "" }];
    const titled = namedCreatures(r.name);
    return titled.length ? titled : namedCreatures(r.description);
  });
}

/**
 * How the ground answers for whoever is met on it: whether they are in their lair, whether that is thrown, and the words for a stated answer.
 * @param {PartyPoint | null} at
 */
function groundOf(at) {
  const says = at ? lairAt(at) : "";
  const street = at !== null && sceneTravelSystem(at.scene) === "settlement";
  return { home: says === "in", throws: (says === "roll" || (!says && !street)) && automationOn("automateLairThrow"), stated: says === "in" || says === "out" ? loc(`lairGround.${says}`) : "" };
}

/**
 * Throw the count of each creature named: the count printed beside it, else the creature's
 * own number on that line. Whether it is in its lair comes first and says which side is read:
 * as the ground they are met on states, else by a throw against its lair chance (JJ 42; MM 15
 * for a dungeon), which a city's streets have no step for. A side that gives no number of bodies leaves the wandering one.
 * One that is no creature with bodies is left out.
 * @param {Named[]} named
 * @param {import("../lib/group-encounter-logic.mjs").RollContext} context
 * @param {PartyPoint | null} at where they are met
 * @returns {Promise<RolledLine[]>}
 */
export async function rollMet(named, context, at) {
  const { home, throws, stated } = groundOf(at);
  /** @type {RolledLine[]} */
  const lines = [];
  for (const { uuid, variant = "", formula } of named) {
    const found = variant ? variantCreatures().find((row) => row.uuid === uuid && row.variant === variant) : await actorOf(uuid);
    if (!found || !isCreatureStack({ template: { type: found.type } })) continue;
    const creature = /** @type {import("../lib/library.mjs").LibraryDoc} */ (/** @type {unknown} */ (found));
    const thrown = throws ? await throwLair(creature) : null;
    const lair = home || Boolean(thrown?.inLair);
    const inside = lair ? countDice(creature, { formula, context, state: "lair" }) : null;
    const dice = inside?.formula ? inside : countDice(creature, { formula, context });
    const lairText = thrown ? loc(lair ? "lairIn" : "lairOut", { total: String(thrown.die.total), chance: String(thrown.chance) }) : stated;
    const roll = await rollCount(dice.formula);
    lines.push({ uuid, variant, name: found.name, formula: dice.formula, count: roll?.total ?? 1, source: roll ? dice.source : loc("noDice"), roll, lair, lairText });
  }
  return lines;
}

/**
 * Where an encounter stands: at the base's token where `base` names one, else where the party really is. Null for neither on a map.
 * @param {Formation} formation
 * @param {string} base
 * @returns {PartyPoint | null}
 */
export function standing(formation, base) {
  /** @type {unknown} */
  const token = base ? fromUuidSync(base) : null;
  /** @type {unknown} */
  const at = base ? isRecord(token) && token["documentName"] === "Token" && tokenPoint(token) : truePartyPoint(formation);
  return isRecord(at) ? /** @type {PartyPoint} */ (/** @type {unknown} */ (at)) : null;
}

/**
 * What the card and the sighting keep of a throw's lines, with the place they were met in.
 * @param {Formation} formation
 * @param {RolledLine[]} lines
 * @param {string} [base] the uuid of the base's token, for a throw made at the base
 * @returns {Met}
 */
export function metOf(formation, lines, base = "") {
  const at = standing(formation, base);
  const place = at ? /** @type {Actor | undefined} */ (placesAround({ ...at.point, elevation: at.elevation }, at.scene)[0]?.place) : undefined;
  return {
    lines: lines.map(({ uuid, variant, name, formula, count, lair }) => ({ uuid, variant, name, formula, count, lair })),
    base,
    placeUuid: place?.uuid ?? "",
    placeName: place?.name ?? "",
    settled: null,
  };
}

/**
 * What Keep it here does, or why it cannot.
 * @param {Met} met
 * @returns {string}
 */
export const metKeepTip = (met) => (met.placeUuid ? loc("keepTip", { place: met.placeName }) : loc("noPlace"));

/**
 * What Put on the map does.
 * @param {Met} met
 * @returns {string}
 */
export const metPlaceTip = (met) => loc(met.base ? "placeTipBase" : "placeTip");

/**
 * The two buttons of a card's lines.
 * @param {Met} met
 * @returns {import("../lib/roll-card.mjs").RollCardAction[]}
 */
export const metButtons = (met) => [
  { action: "acks-extras-met-keep", label: loc("keep"), icon: "fa-solid fa-thumbtack", tooltip: metKeepTip(met), disabled: !met.placeUuid },
  { action: "acks-extras-met-place", label: loc("place"), icon: "fa-solid fa-map-location-dot", tooltip: metPlaceTip(met) },
];

/**
 * The lines an entry's data or a message's flag holds, or null.
 * @param {unknown} held
 * @returns {Met | null}
 */
export const metIn = (held) => (isRecord(held) && Array.isArray(held["lines"]) ? /** @type {Met} */ (/** @type {unknown} */ (held)) : null);

/**
 * The module's flags on a message that carries an encounter's lines.
 * @param {Formation} formation
 * @param {Met} met
 */
export const metFlags = (formation, met) => ({ [MET_FLAG]: { ...met, formationId: formation.id } });

/**
 * What a journey's encounter card draws and keeps of the creatures it met; null where it named none.
 * @param {Formation} formation
 * @param {unknown} creature the one named outright, or null
 * @param {unknown} results the drawn results of a zone's table
 * @returns {Promise<{met: Met, flags: ReturnType<typeof metFlags>, view: {lines: RolledLine[], buttons: ReturnType<typeof metButtons>, stands: string}} | null>}
 */
export async function meetOnJourney(formation, creature, results) {
  const outright = isRecord(creature) && typeof creature["uuid"] === "string" ? [{ uuid: creature["uuid"], variant: typeof creature["variant"] === "string" ? creature["variant"] : "", formula: "" }] : [];
  const drawn = creaturesIn(/** @type {TableResult[] | null | undefined} */ (results) ?? []);
  const lines = await rollMet([...outright, ...drawn], "wilderness", standing(formation, ""));
  if (!lines.length) return null;
  const met = metOf(formation, lines);
  return { met, flags: metFlags(formation, met), view: { lines, buttons: metButtons(met), stands: met.placeName ? loc("stands", { place: met.placeName }) : "" } };
}
