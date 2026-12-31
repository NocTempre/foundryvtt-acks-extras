/* global game, foundry, Hooks */
/**
 * The encounter throw on the table: runs the chain for a journeying
 * formation, resolves a drawn creature against the world and the imported
 * library, and posts ONE Judge-whispered card showing every step's roll —
 * the door-helper idiom, a decomposed throw shown before anything is acted
 * on. The feed keeps two entries of it (`sightings.mjs`): one public line the same for a throw that met nothing and one whose creature was not seen, and a Judge-only
 * entry that links this card. Detection states are GUIDANCE for core's own Surprise Matrix, which
 * opens at combat start and owns the matrix, the rolls and the evade
 * permission; reactions belong to the influence feature. This module only
 * asks the questions the chain answers.
 *
 * Triggers: the panel's own button always; walking a travel cadence unit
 * (the imported table's hex, in miles) and ending the day only under the world
 * setting — the cadence half reads the imported `encounterFrequency` table
 * (hunt and search slots throw per slot; a camp day throws its resting cells,
 * a night cell counted in nights gating the throw by its period on a die the
 * card declares).
 *
 * The encounter zones under the party's true position (`journeyZones`) shape
 * every throw here: a zone's target replaces the territory throw, a zone's
 * table is drawn onto the same card in place of the creature step, and a
 * zone's cadence decides which of the triggers above throw at all.
 */
import { isMonsterChassis } from "../lib/actor-read.mjs";
import { MODULE_ID, TEMPLATE_TYPE } from "../lib/constants.mjs";
import { getMonsterExtras } from "../lib/senses.mjs";
import * as services from "../lib/services.mjs";
import { bindCardButton } from "../lib/card-buttons.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { groupTree } from "../lib/group-logic.mjs";
import { docOf, makeLoc, fractionLabel, numOrNull, elementOf } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { creatureFamily, creatureResolver, resolveCreature, standInOf } from "./creature-link.mjs";
import { TRAVEL_DOC } from "../vehicles/vehicle-speed.mjs";
import { uniform } from "../lib/dice-random.mjs";
import { citeOf, optTable } from "../lib/tables.mjs";
import { loadVariantCreatures } from "../lib/template-variants.mjs";
import { tableTip } from "./figure-tip.mjs";
import { DELVE_ENCOUNTER_DOC, importedEncounterCadence } from "./constants.mjs";
import { travelOf, trueTravelOf, storedTravelOf, DAY_KINDS } from "./travel-state.mjs";
import { roadUsed, wideCost } from "./wide-march.mjs";
import {
  ENCOUNTERS_DOC,
  ENCOUNTER_OUTCOMES,
  ENCOUNTER_TERRAINS,
  detection,
  die,
  evasionTarget,
  flattenTerrainDraw,
  headEquivalents,
  headsByKind,
  visibilityMax,
  sightLoss,
} from "./encounters.mjs";
import { encounterSight } from "./night-sight.mjs";
import { encounterTerrainOf } from "../lib/encounter-terrains.mjs";
import { formationSets, refuseQuiet } from "./rules.mjs";
import { SECONDS_PER_HOUR, turnSeconds as importedTurnSeconds } from "../lib/time-unit.mjs";
import { cadenceOf } from "./march.mjs";
import { WEATHER_DOC, conditionsOf } from "./weather.mjs";
import { weatherEffects, throwPenalty } from "./weather-effects.mjs";
import { markTerrainEncounter } from "./poi.mjs";
import { isHexScene } from "../battlemap/terrain-paint.mjs";
import { sceneMilesPerCell } from "../lib/distance-units.mjs";
import { clockReading } from "../lib/world-time.mjs";
import { cellBodies, getMemberActor, getPartyScene, patchFormation, realMembers } from "./formation-model.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { mountOf } from "../lib/mount.mjs";
import { outcomeLabel } from "../lib/encounter-keys.mjs";
import { askJourney, throwJourney } from "./encounter-journey.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { journeyGround, journeyZones } from "./encounter-zone.mjs";
import { addSighting } from "./sighting-store.mjs";
import { meetOnJourney } from "./encounter-lines.mjs";
import { findButtons } from "./terrain-finds.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** World setting: hex entries and End Day roll their owed throws. */
export const SETTING_TRAVEL_ENCOUNTERS = "travelEncounters";

/** Whether the world setting has the journey throw its owed encounters. */
export const encountersOn = () => {
  try {
    return Boolean(game.settings.get(MODULE_ID, SETTING_TRAVEL_ENCOUNTERS));
  } catch {
    return false;
  }
};

/** `resolveCreature` (`creature-link.mjs`), exported here for the card's callers and the API. */
export { resolveCreature };

/** Deepest indent class a nested line takes. */
const MAX_DEPTH = 3;

/** The localized word for a terrain kind's list: the label its territory outcome carries. */
const kindLabel = (kind) => {
  const outcome = Object.values(ENCOUNTER_OUTCOMES).find((o) => o.terrainKind === kind);
  return outcome ? game.i18n.localize(outcome.label) : "";
};

/**
 * A drawn creature's face on the card: `{actor, link, note}`. `actor` is the
 * row its label resolves to, through the notes of the terrain table it was drawn
 * from (`creatureResolver`); `link` is the `@UUID` link text, or for a label
 * that rolls a die for its type, the label with each kind of the family as a
 * link the Judge picks among. `note` says in the module's words that nothing
 * answers the label, and is null otherwise.
 */
function creatureFace(creature) {
  /** @type {{name: string, table?: string|null}} */
  const { name: label, table = null } = creature;
  const actor = creatureResolver({ standIn: (name) => standInOf(name, table) })(label);
  if (actor) return { actor, link: `@UUID[${actor.uuid}]{${creature.name}}`, note: null };
  const family = creatureFamily(creature.name, { table });
  if (family.length) return { actor: null, link: `${creature.name}: ${family.map((r) => `@UUID[${r.uuid}]{${r.name}}`).join(" / ")}`, note: null };
  return { actor: null, link: null, note: loc("travel.enc.creatureNoRow") };
}

/**
 * A terrain draw as flat card lines, in resolution order:
 * `{ depth, text, roll, die, name, link, kind }`. `depth` is the nesting
 * depth capped for the CSS class; `trap` is the equivalent trap a hazard row
 * names, or null; `button` applies the result (`terrain-finds.mjs`), where it
 * has one; `kind` is the line's type (roll,
 * discarded, rerolled, follow, lookup, either, creature, exhausted). A node
 * gives its own line, then its sub-table rolls, lookups, share-split and
 * creature one level in; a creature name resolves through
 * `resolveCreature` for a link. A missing table gives no line (the card
 * names it once). Takes an old-shaped draw as a single node.
 */
export function terrainDrawLines(draw) {
  const lines = [];
  const buttons = findButtons(draw);
  const at = (depth, line) => lines.push({ roll: null, die: null, name: null, link: null, trap: null, ...line, depth: Math.min(depth, MAX_DEPTH) });
  for (const { depth, node } of flattenTerrainDraw(draw)) {
    if (node.exhausted) {
      at(depth, { text: loc("travel.enc.draw.exhausted"), kind: "exhausted" });
      continue;
    }
    if (!node.ok) continue;
    const lead = node.setAside ?? node.via;
    const label = kindLabel(node.kind);
    at(depth, {
      text: lead ? [loc(`travel.enc.draw.${lead}`), label].filter(Boolean).join(": ") : label,
      roll: node.roll,
      die: 12,
      name: node.name,
      kind: node.setAside ?? "roll",
      button: buttons.get(node),
    });
    if (node.setAside) continue;
    for (const f of (node.follow ?? []).filter((x) => x.ok)) {
      at(depth + 1, {
        text: loc(`travel.enc.sub.${f.table}`), roll: f.roll, die: f.die, name: f.name, kind: "follow", trap: f.trap ?? null,
      });
    }
    for (const l of (node.lookups ?? []).filter((x) => x.ok)) {
      const value = typeof l.value === "number" && l.value > 0 ? `+${l.value}` : String(l.value);
      at(depth + 1, { text: loc(`travel.enc.lookup.${l.kind}`), name: value, kind: "lookup" });
    }
    if (node.either) {
      at(depth + 1, {
        text: `${loc("travel.enc.draw.either")} ≤${node.either.share}`,
        roll: node.either.roll,
        die: 100,
        name: kindLabel(node.either.kind),
        kind: "either",
      });
    }
    if (node.creature?.name) {
      const face = creatureFace(node.creature);
      at(depth + 1, {
        text: `${loc("travel.enc.draw.monster")}: ${loc(`travel.enc.rarity.${node.creature.rarity}`)}`,
        roll: node.creature.roll,
        die: 100,
        name: node.creature.name,
        link: face.link,
        note: face.note,
        kind: "creature",
      });
    }
  }
  return lines;
}

/**
 * The marching order as `headsByKind` counts it: a row for each member with the
 * party. A mount someone rides has none, since its rider is counted as mounted.
 * @param {object} formation
 * @param {string[]} [behind] the uuids of those who are not with it now
 */
function headRows(formation, behind = []) {
  const members = realMembers(formation);
  const ridden = new Set(members.map((/** @type {object} */ member) => mountOf(getMemberActor(member))?.id).filter(Boolean));
  return members.flatMap((/** @type {{left?: boolean}} */ member) => {
    const actor = member.left ? null : getMemberActor(member);
    if (!actor || behind.includes(actor.uuid) || actor.type === VEHICLE_TYPE || ridden.has(actor.id)) return [];
    return [{
      name: actor.name,
      bodies: cellBodies(member),
      mounted: Boolean(mountOf(actor)),
      size: isMonsterChassis(actor) ? sizeOf(actor) : null,
      trackless: holdsAbility(actor, "kw:passingWithoutTrace", /^passing without trace$/iu),
    }];
  });
}

/**
 * A creature's size category, or null where none is set.
 * @param {unknown} actor
 * @returns {string | null}
 */
function sizeOf(actor) {
  const size = getMonsterExtras(/** @type {object | null} */ (actor))?.size;
  return typeof size === "string" ? size : null;
}

/**
 * How many men a party counts as to those who chase it (RR p. 284), with the troops that march beside it.
 * @param {object} formation
 * @param {{behind?: string[], troops?: {uuid: string, stackKey: string, men: number | null}[]}} [going]
 */
export function chasedHeads(formation, { behind = [], troops = [] } = {}) {
  /** @type {Set<string>} */
  const within = new Set();
  for (const member of realMembers(formation)) {
    const actor = getMemberActor(member);
    for (const { uuid } of /** @type {{uuid: string}[]} */ (actor ? [actor, ...groupTree(actor)] : [])) within.add(uuid);
  }
  const beside = troops.filter(({ uuid }) => !within.has(uuid)).map(({ uuid, stackKey, men }) => {
    const source = /** @type {{system?: {stacks?: {key: string, mounted?: boolean, template: {snapshot: object}}[]}} | null} */ (docOf(uuid));
    const stack = source?.system?.stacks?.find(({ key }) => key === stackKey);
    return { bodies: men ?? 0, mounted: Boolean(stack?.mounted), size: sizeOf(stack ? stack.template.snapshot : source), trackless: false };
  });
  return Math.max(1, headEquivalents(headsByKind([...headRows(formation, behind), ...beside], { trackless: false })));
}

/**
 * How many men one of the drawn creature counts as to an onlooker, by its size category; one where no row answers.
 * @param {unknown} actor
 */
function creatureHeads(actor) {
  return headEquivalents(headsByKind([{ bodies: 1, mounted: false, size: sizeOf(actor), trackless: false }]));
}

/**
 * Run one throw for a journeying formation and post its card. `night` names a
 * throw made after dark: it reads each zone's target after dark where it states
 * one, and shifts the settled-country column for any throw but a rest's
 * (JJ p. 42 shifts it for travel). The activity is
 * the cadence line the card cites, and `hex` (`{label}`) names the hex the
 * throw was made in. The country is the party's true position's
 * (`trueTravelOf`), and so are the zones that supply the throw's target and
 * table (`journeyZones`); a creature step the chain hands to the zone's table
 * is drawn here, quietly, and shown on the same card.
 *
 * `nights` is the length, in nights, of the period a rest throw stands for
 * (the imported cadence cell's), so the card can say which night it falls on;
 * `rng` is a [0, 1) source for every die the throw rolls; `day` is the day the
 * feed files the throw under where that is not the open one (the day End day
 * closed). Resolves the chain,
 * with the card's ChatMessage as `chain.message`.
 *
 * Where the zone or the scene is marked "No roll" nothing is thrown: a `manual`
 * throw says who marked it and answers `{noRoll: true}`, any other answers null.
 * `over` is the board's answer for this one throw (`askJourneyEncounter`).
 * `ahead` is this very night thrown for before its hours run (`rest-stop.mjs`): the hours of it that are over, and what keeps the
 * Judge's own feed entry until the hour comes, since every client holds the party's record.
 */
export const postEncounterThrow = formationSets.encounters.command(async (formation, { activity = "travel", night = false, hex = null, nights = 0, rng = uniform, day = null, manual = false, over = null, ahead = null } = {}) => {
  const travel = trueTravelOf(formation);
  const zones = journeyZones(formation, { night });
  const inTheDark = night && activity !== "rest";
  const thrown = await throwJourney(formation, { layers: zones.layers, manual, over }, {
    ...countryOf(formation, travel),
    night: inTheDark,
    restingOrKnownRoute: travel.day?.kind === "camp" || activity === "rest" || travel.following === "knownRoute",
    target: zones.fields.encounterTarget,
    die: importedEncounterCadence().die,
    rng,
  });
  if (!thrown) return manual ? { noRoll: true } : null;
  const { chain, zoneDraw, terrain } = thrown;
  chain.message = await postEncounterCard(formation, chain, { terrain, activity, night, hex, travel, zones, zoneDraw, nights, rng, day, ahead });
  return chain;
}, { refuse: refuseQuiet });

/** The country a journeying party stands in, as the encounter throw reads it. */
const countryOf = (formation, travel) => ({
  terrain: encounterTerrainOf(travel),
  territory: travel.territory,
  road: roadUsed(formation, travel.road) !== "none" || travel.following === "river",
});

/**
 * The board of a journey's encounter throw, opened on what the throw would read.
 * @param {import("./encounter-journey.mjs").Party} formation
 * @returns {Promise<import("./encounter-board.mjs").EncounterOverride | null>} null when nothing is to be rolled
 */
export const askJourneyEncounter = (formation) =>
  askJourney(formation, journeyZones(formation).layers, countryOf(formation, trueTravelOf(formation)), getPartyScene(formation));

/**
 * Where in its period an encounter falls, as card lines `{key, n, of?}` for
 * `travel.enc.when.<key>`. Every die has one face per unit of the span it
 * places the encounter in, counted from the calendar or an imported figure:
 * the mile of a per-hex throw (`mileHex`, the cadence unit in miles), the turn
 * of a per-hour throw (`secondsPerHour` over `turnSeconds`, the turn's length in
 * `lib/time-unit.mjs`), the hour of the
 * day or night of a rest period (the bounds of `clock`, a `clockReading`) and,
 * for a rest period of `nights` nights, the night. A per-attempt throw, and a
 * span nothing states, answers no line.
 * @param {object} o
 * @param {string} o.activity  the cadence line the throw cites
 * @param {boolean} [o.night]  a rest through the dark rather than the light
 * @param {number|null} [o.mileHex]
 * @param {number|null} [o.secondsPerHour]
 * @param {number} [o.turnSeconds]
 * @param {object|null} [o.clock]
 * @param {number} [o.nights]
 * @param {number} [o.gone] the hours of the night that are over when it is thrown, which it cannot fall in
 * @param {() => number} [o.rng]
 * @returns {Array<{key: string, n: number, of?: number}>}
 */
export function encounterWhen({
  activity, night = false, mileHex = null, secondsPerHour = null, turnSeconds = importedTurnSeconds(),
  clock = null, nights = 0, gone = 0, rng = uniform,
} = {}) {
  if (activity === "travel") {
    const miles = numOrNull(mileHex);
    return miles > 0 ? [{ key: "mile", n: die(Math.max(1, Math.round(miles)), rng) }] : [];
  }
  if (activity === "search") {
    const perHour = numOrNull(secondsPerHour) > 0 ? Number(secondsPerHour) : SECONDS_PER_HOUR;
    const turns = Math.floor(perHour / turnSeconds);
    return turns >= 1 ? [{ key: "turn", n: die(turns, rng) }] : [];
  }
  if (activity !== "rest") return [];

  const lines = [];
  const period = Math.floor(Number(nights) || 0);
  if (period > 1) lines.push({ key: "night", n: die(period, rng), of: period });
  const perDay = numOrNull(clock?.hoursPerDay);
  const dawn = numOrNull(clock?.dawn);
  const dusk = numOrNull(clock?.dusk);
  if (perDay > 0 && dawn != null && dusk != null && dawn !== dusk) {
    const from = night ? dusk : dawn;
    const to = night ? dawn : dusk;
    const span = Math.floor((((to - from) % perDay) + perDay) % perDay);
    if (span >= 1) lines.push({ key: night ? "hourDusk" : "hourDawn", n: gone > 0 && gone < span ? gone + die(span - gone, rng) : die(span, rng) });
  }
  return lines;
}

/** The zone throw's line on the card: dice, roll, target, and a tooltip each saying where it came from. */
function zoneThrowView(zone, zones) {
  const made = zone.ok === true;
  const cite = made ? citeOf(DELVE_ENCOUNTER_DOC, "die") : null;
  const region = zones?.sources?.encounterTarget?.region?.name ?? "";
  return {
    die: made ? zone.die : null,
    roll: made ? zone.roll : null,
    target: zone.target,
    dieTip: !made ? loc("travel.enc.zoneDieCite") : cite ? loc("chat.cadenceFrom.import", { cite }) : loc("chat.cadenceFrom.override"),
    targetTip: region ? loc("chat.cadenceFrom.zone", { name: region }) : "",
  };
}

/**
 * What the Group generator opens on, as the card's button holds it.
 * @param {unknown} button
 */
function standUpAsk(button) {
  const { creature: source, variant, context, state } = /** @type {HTMLElement} */ (button).dataset;
  return { source, variant, context, state };
}

/**
 * The side a creature's lair throw found on this card, "" where none was thrown.
 * @param {import("./encounter-lines.mjs").RolledLine[] | undefined} lines
 * @param {unknown} creature
 */
function thrownSide(lines, creature) {
  const { uuid } = /** @type {{uuid?: string} | null} */ (creature) ?? {};
  const line = lines?.find((one) => one.uuid === uuid && one.lairText);
  if (!line) return "";
  return line.lair ? "lair" : "wandering";
}

/**
 * The chain as one whispered card. `zones` is `journeyZones`'s answer, named
 * on a line of its own; `zoneDraw` is what the zone's table drew, or names the
 * zone whose table is gone.
 *
 * An encounter (a throw that is not "no encounter") also says where in its
 * period it falls (`encounterWhen`; `nights` and `rng` as `postEncounterThrow`
 * takes them), and a terrain encounter on a scene is left on the Judge's map as
 * a persistent marker. The sky's effects the Judge needs at the encounter ride
 * the card as chips, and its visibility limits the distance the party is seen from.
 * With a terrain and a thrown distance the card also says who saw whom
 * (`detection`, fed the very distance printed). The message carries the card's
 * facts in `flags[MODULE_ID].encounter`.
 *
 * A throw that answered (`missingThrow` false) writes the feed's public entry,
 * identical whatever it met, and a throw with a result also writes the Judge-only
 * entry that links the card (`sightings.mjs`). The entries carry no hex of this
 * function's: the feed reads the believed one itself.
 * @returns the created ChatMessage
 */
export const postEncounterCard = formationSets.encounters.command(async (formation, chain, {
  terrain, activity, night, hex = null, travel, zones = null, zoneDraw = null, nights = 0, rng = uniform, day = null, ahead = null,
} = {}) => {
  await loadVariantCreatures();
  const outcomeKey = chain.outcome ?? chain.territory?.outcome ?? "none";
  const creature = chain.creature?.ok ? chain.creature : null;
  const face = creature ? creatureFace(creature) : null;
  const actor = face?.actor ?? null;
  const t = travel ?? travelOf(formation);

  const rows = headRows(formation);
  const size = headEquivalents(headsByKind(rows));
  const chased = Math.max(1, headEquivalents(headsByKind(rows, { trackless: false })));
  const evasion = terrain ? evasionTarget({ terrain, partySize: chased }) : { ok: false };
  const fx = weatherEffects(conditionsOf(t.weather), { terrain: t.ground });
  const seen = encounterSight(formation, t, { night, resting: activity === "rest" });
  const cut = seen.lit ? 0 : sightLoss(terrain);
  const ground = journeyGround(formation);
  const sky = ground.sight === 1 ? fx.visibility : { ...fx.visibility, factor: (numOrNull(fx.visibility.factor) ?? 1) * ground.sight };
  const distance = chain.distance?.ok ? { ...chain.distance, feet: Math.round(chain.distance.feet * ground.sight) } : null;
  const visible = seen.line(visibilityMax({ light: seen.light, heads: size, weather: sky, terrain }), size);
  // Who saw whom, from the distance this very card prints.
  const sight = terrain && distance
    ? detection({ partyTerrain: terrain, partyHeads: size, monsterHeads: creatureHeads(actor), light: seen.light, partyLit: seen.lit, weather: sky, partyRoll: distance, rng })
    : null;
  const isNone = outcomeKey === "none";
  // A throw the registry could not answer leaves the card at its first lines.
  const missingThrow = Boolean((chain.territory && !chain.territory.ok) || (chain.zone && !chain.zone.ok));

  const effects = [];
  for (const kind of ["missile", "listening"]) {
    const value = throwPenalty(fx, kind);
    if (value) effects.push({ label: loc(`travel.enc.effects.${kind}`), value: signed(value) });
  }
  const unwary = wideCost(formation, t.ground, "surprise");
  if (unwary !== null) effects.push({ label: loc("travel.enc.effects.wide"), value: signed(unwary) });
  if (fx.dust) {
    effects.push({
      label: loc("travel.enc.effects.dust"),
      value: fx.dust.speed == null ? "" : `×${fractionLabel(fx.dust.speed)}`,
    });
  }

  let when = [];
  let whenLines = [];
  if (!isNone) {
    const scene = getPartyScene(formation);
    const cadence = cadenceOf({
      isHex: scene ? isHexScene(scene) : false,
      milesPerCell: scene ? sceneMilesPerCell(scene) : 0,
      mileHex: cadenceMilesFor(t.territory),
    });
    const clock = clockReading();
    whenLines = encounterWhen({
      activity, night, mileHex: cadence.miles, secondsPerHour: clock?.secondsPerHour ?? null, clock, nights: ahead ? 0 : nights, gone: ahead?.gone ?? 0, rng,
    });
    when = whenLines.map((line) => loc(`travel.enc.when.${line.key}`, { n: line.n, of: line.of }));
  }

  // A terrain encounter is a place on the map, so it stays there for the Judge.
  const terrainKind = ENCOUNTER_OUTCOMES[outcomeKey]?.terrainKind;
  let marked = false;
  if (terrainKind && !isNone && game.user?.isGM) {
    const note = await markTerrainEncounter(formation, {
      outcome: outcomeKey,
      name: chain.terrainEncounter?.ok ? chain.terrainEncounter.name : "",
      table: terrainKind,
    });
    marked = Boolean(note);
  }

  const lines = isNone || missingThrow ? null : await meetOnJourney(formation, actor, zoneDraw?.results);

  // A civilised draw names no monster table.
  const drawnFrom = /** @type {{table?: string} | null} */ (creature)?.table;
  const view = {
    activity: loc(`travel.enc.activity.${activity}`),
    hexLabel: hex?.label || null,
    night,
    terrain: terrain ? game.i18n.localize(ENCOUNTER_TERRAINS[terrain].label) : null,
    noTerrain: !terrain,
    rolls: (chain.territory?.rolls ?? []).map((/** @type {{column: string | null, name?: string, roll: number, outcome: string}} */ r) => ({
      column: r.column ? loc(`travel.enc.column.${r.column}`) : r.name,
      roll: r.roll,
      outcome: game.i18n.localize(ENCOUNTER_OUTCOMES[r.outcome]?.label ?? ENCOUNTER_OUTCOMES.none.label),
    })),
    tips: {
      territory: tableTip(ENCOUNTERS_DOC, ["territory"]),
      rarity: tableTip(ENCOUNTERS_DOC, ["rarity"]),
      creature: tableTip(ENCOUNTERS_DOC, [drawnFrom ? `monsters.${drawnFrom}` : "civilized"]),
      terrain: tableTip(ENCOUNTERS_DOC, ["terrainEncounters", "terrainSubTables"]),
      distance: tableTip(ENCOUNTERS_DOC, ["distance"]),
      sight: tableTip(ENCOUNTERS_DOC, ["visibility", "terrainSight"], [loc("travel.enc.tip.sight")]),
      effects: tableTip(WEATHER_DOC, ["conditionEffects"], [loc("travel.enc.tip.sky")]),
      evasion: tableTip(ENCOUNTERS_DOC, ["evasion"], [loc("travel.enc.tip.evasion")]),
    },
    missingThrow,
    outcome: game.i18n.localize(outcomeLabel(outcomeKey)),
    isNone,
    downgraded: chain.downgraded ? game.i18n.localize(ENCOUNTER_OUTCOMES[chain.downgraded]?.label ?? "") : null,
    rarity: chain.rarity?.ok ? { roll: chain.rarity.roll, label: loc(`travel.enc.rarity.${chain.rarity.rarity}`) } : null,
    creature: creature
      ? { roll: creature.roll, name: creature.name, link: face.link, note: face.note }
      : null,
    terrainLines: terrainDrawLines(chain.terrainEncounter),
    noRow: [chain.distance].some((step) => step && !step.ok && step.noRow),
    distance: distance ? { feet: distance.feet, dice: distance.dice, mult: distance.mult } : null,
    sightGround: ground.sight === 1 ? null : { factor: fractionLabel(ground.sight), name: ground.sightName },
    visible,
    sightCut: visible && cut > 0 ? loc("travel.enc.sightCut", { percent: cut }) : "",
    nightUnset: seen.unset,
    asleep: seen.asleep.join(", "),
    sight: Boolean(sight?.ok),
    start: sight?.ok ? sight.feet : null,
    startCapped: Boolean(sight?.ok) && sight.feet !== distance.feet,
    partySees: sight?.ok ? sight.partySees : null,
    monstersSee: sight?.ok ? sight.monstersSee : null,
    partySize: chased,
    evasion: evasion.ok ? evasion.target : null,
    evade: Boolean(terrain && chain.distance),
    zone: (zones?.regions ?? []).map((r) => r?.name).filter(Boolean).join(", ") || null,
    zoneThrow: chain.zone ? zoneThrowView(chain.zone, zones) : null,
    zoneDraw: zoneDraw && !zoneDraw.missing ? zoneDraw : null,
    zoneMissing: zoneDraw?.missing ? zoneDraw.zone || "?" : null,
    effects,
    when,
    marked,
    met: lines?.view,
    // The creature's uuid, where it is one the Group generator stands up (a monster, an animal or a template).
    variant: actor?.variant ?? "",
    // The side its lair throw found, so the generator does not throw it again.
    side: thrownSide(lines?.view.lines, actor),
    standUp: actor && (isMonsterChassis(actor) || actor.type === TEMPLATE_TYPE) ? actor.uuid : "",
  };

  const content = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/formation/encounter-card.hbs`,
    view,
  );
  // What the card prints also rides the message as data, so anything reading
  // the chat log later does not parse the HTML to learn who saw whom.
  const message = await postToJudges({
    speaker: { alias: loc("travel.enc.speaker") },
    content,
    flags: {
      [MODULE_ID]: {
        ...lines?.flags,
        encounter: {
          formationId: formation.id,
          hex: hex?.label ?? null,
          activity,
          night: Boolean(night),
          terrain: terrain || null,
          outcome: missingThrow ? null : outcomeKey,
          creature: creature?.name ?? null,
          distance: distance?.feet ?? null,
          start: view.start,
          partySees: view.partySees,
          monstersSee: view.monstersSee,
          light: seen.light,
          evasion: view.evasion,
          partySize: chased,
          trackless: rows.filter((row) => row.trackless).map((row) => row.name),
          creatureUuid: actor?.uuid ?? null,
          when: whenLines,
        },
      },
    },
  });
  if (!missingThrow) {
    const told = await addSighting(formation, { kind: "encounter", summary: "encounter", data: { night: Boolean(night) }, day });
    if (!isNone) {
      /** @type {Parameters<typeof addSighting>[1]} */
      const entry = {
        kind: "encounter",
        summary: "encounterJudge",
        secret: true,
        messageId: message?.id ?? null,
        day,
        data: {
          result: outcomeKey,
          outcomeLabel: outcomeLabel(outcomeKey),
          creature: creature?.name ?? null,
          distance: distance?.feet ?? null,
          start: view.start,
          partySees: view.partySees,
          night: Boolean(night),
          met: lines?.met ?? null,
          publicId: told?.id ?? null,
          resolved: null,
        },
      };
      const held = /** @type {Ahead | null} */ (ahead);
      if (held) await held.keep(/** @type {ChatMessage.Implementation} */ (/** @type {unknown} */ (message)), whenLines, entry);
      else await addSighting(formation, entry);
    }
  }
  return message;
}, { refuse: refuseQuiet });

/**
 * Bind the card's Stand up… on render, per viewer: the button is kept for a seat that may create actors,
 * where the Group generator is registered, and taken off the card for any other. A throw is made on
 * the wilderness line, so the window opens on it; the state is the window's own default, since the
 * card records none. Called once.
 */
export function installEncounterCardActions() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root) return;
    for (const button of root.querySelectorAll(".acks-extras-encounter-card-standup")) {
      const open = services.get("group-generator")?.open;
      if (!game.user?.can?.("ACTOR_CREATE") || !open) {
        button.closest("p")?.remove();
        continue;
      }
      bindCardButton(button, () => open(standUpAsk(button)), { busy: false, failed: "the Group generator did not open" });
    }
  });
}

/**
 * The imported travelling cadence for a territory, in miles — the distance one
 * encounter-frequency hex spans — or null when the table is not imported or
 * the cell is not a per-hex one.
 */
export function cadenceMilesFor(territory) {
  const cell = optTable(TRAVEL_DOC, "encounterFrequency")?.traveling?.[territory];
  const miles = Number(cell?.mileHex);
  return cell?.kind === "perHex" && miles > 0 ? miles : null;
}

/**
 * A cadence unit was walked on a journey, or a zone entered: throw, when the
 * setting says to. `night` keys the column shift; `hex` names the hex on the
 * card; `activity` is the cadence line it cites.
 */
export async function maybeHexThrow(formation, { night = false, hex = null, activity = "travel" } = {}) {
  if (!formation || !encountersOn()) return null;
  const t = travelOf(formation);
  if (t.mode !== "journey") return null;
  return postEncounterThrow(formation, { activity, night, hex });
}

/** @typedef {{gone: number, keep: (card: ChatMessage.Implementation, when: unknown, entry: Parameters<typeof addSighting>[1]) => Promise<unknown>}} Ahead */
/**
 * What a rest's night owes, thrown before its hours run. The day is still open, so its number is the open one's.
 * @param {{id: string, name: string}} formation
 * @param {Ahead} ahead what `postEncounterThrow` takes
 */
export async function rollNightEncounters(formation, ahead) {
  if (!encountersOn() || trueTravelOf(formation).mode !== "journey") return;
  await nightWithTables(formation, { day: (Number(travelOf(formation).dayCount) || 0) + 1, ahead });
}

/**
 * End Day's owed throws, from the imported frequency table and the finished
 * day's own slots: one per hunt or search hour, and the camp's resting
 * cells — a cell counted in nights gates its throw on a die of that many
 * sides (the book randomizes timing within a period; the card says which
 * die gated it). Hex throws already fired as the hexes were entered.
 *
 * Inside zones whose composed cadence is `periods`, a stated `dayThrows`
 * replaces the day's cells — the hunt and search slots and the resting day —
 * with that many throws, as travel on a day that travelled and as rest
 * otherwise; a stated `nightThrows` replaces the resting night with that many
 * night throws. A count of 0 leaves its half to the imported cells.
 *
 * Managing traps is its own cell, per attempt: the day owes one throw per
 * `per` traps declared (`entry.traps`, else the board's) plus the carry of
 * earlier days, and the remainder is written back to `travel.trapsCarry`. A
 * stated "none" owes nothing and clears the carry. `rng` is the source the
 * throws' dice use. The cells are the territory's at the party's true
 * position (`trueTravelOf`). Each throw is filed in the feed under the day End
 * day closed (`entry.day`).
 */
export async function rollDayEncounters(formation, entry, opts = {}) {
  if (!formation || !encountersOn()) return;
  if (trueTravelOf(formation).mode !== "journey") return;
  return rollDayWithTables(formation, entry, opts);
}

/**
 * Tell the Judges a rest's throws were left out, and by which zone.
 * @param {{name: string}} formation
 * @param {string} zone
 */
const postHaven = (formation, zone) => postToJudges({
  speaker: { alias: loc("travel.enc.speaker") },
  content: renderRollCard({ title: loc("travel.enc.haven"), subtitle: formation.name, sections: [], lines: [loc("travel.enc.havenLine", { zone })] }),
});

/** The day's owed throws with the encounter chain's tables in hand: entered only for a party that journeyed with throws on, so a day that owes none loads none. */
const rollDayWithTables = formationSets.encounters.command(async (formation, entry, { rng = uniform } = {}) => {
  const t = trueTravelOf(formation);
  // These throws belong to the day that closed, which the record has already left.
  const closedDay = Number.isFinite(Number(entry?.day)) ? Number(entry.day) : null;
  const zone = journeyZones(formation).fields;
  const periods = zone.journeyCadence === "periods";
  const dayThrows = periods ? zone.dayThrows : 0;
  const travelled = DAY_KINDS[entry?.dayKind]?.travels !== false;

  const freq = optTable(TRAVEL_DOC, "encounterFrequency");
  const cell = (activity) => freq?.[activity]?.[t.territory];

  // A hidden camp is found by nobody, so what its rest owes is not thrown (JJ p. 64).
  const { haven } = journeyGround(formation);
  if (haven && !entry?.nightThrown) await postHaven(formation, haven);

  if (dayThrows && (travelled || !haven)) {
    for (let n = 0; n < dayThrows; n++) await postEncounterThrow(formation, { activity: travelled ? "travel" : "rest", rng, day: closedDay });
  } else if (freq && !dayThrows) {
    for (const slot of entry?.activities ?? []) {
      if (slot === "hunt" && cell("hunting")) await postEncounterThrow(formation, { activity: "hunt", rng, day: closedDay });
      if (slot === "search" && cell("searching")) await postEncounterThrow(formation, { activity: "search", rng, day: closedDay });
    }
    if (!travelled && !haven) {
      const day = cell("restingDay");
      if (day?.kind === "perPeriod") await postEncounterThrow(formation, { activity: "rest", rng, day: closedDay });
    }
  }

  if (freq) {
    const traps = cell("managingTraps");
    if (traps === null || traps?.kind === "perAttempt") {
      const declared = Math.max(0, Math.floor(numOrNull(entry?.traps) ?? t.day.traps));
      const per = Math.max(1, Math.floor(Number(traps?.per) || 1));
      const owed = traps ? Math.floor((declared + t.trapsCarry) / per) : 0;
      const carry = traps ? declared + t.trapsCarry - owed * per : 0;
      for (let n = 0; n < owed; n++) await postEncounterThrow(formation, { activity: "traps", rng, day: closedDay });
      if (carry !== t.trapsCarry) {
        await patchFormation(formation.id, (record) => {
          record.travel = { ...storedTravelOf(record), trapsCarry: carry };
        });
      }
    }
  }

  if (!haven && !entry?.nightThrown) await throwNight(formation, { rng, day: closedDay });
}, { refuse: refuseQuiet });

/** The night's throws alone, for a rest that is about to begin; a hidden camp's Judge is told there are none. */
const nightWithTables = formationSets.encounters.command(async (formation, thrown) => {
  const { haven } = journeyGround(formation);
  if (haven) await postHaven(formation, haven);
  else await throwNight(formation, thrown);
}, { refuse: refuseQuiet });

/**
 * One night's owed throws, with the tables in hand.
 * @param {{id: string, name: string}} formation
 * @param {{rng?: () => number, day: number | null, ahead?: Ahead | null}} thrown
 */
async function throwNight(formation, { rng = uniform, day, ahead = null }) {
  const zone = journeyZones(formation).fields;
  const nightThrows = zone.journeyCadence === "periods" ? zone.nightThrows : 0;
  const freq = optTable(TRAVEL_DOC, "encounterFrequency");
  if (nightThrows) {
    for (let n = 0; n < nightThrows; n++) await postEncounterThrow(formation, { activity: "rest", night: true, rng, day, ahead });
  } else if (freq) {
    const nightCell = freq.restingNight?.[trueTravelOf(formation).territory];
    if (nightCell?.kind === "perPeriod") {
      const nights = Number(nightCell.nights) || 0;
      const due = nights <= 1 || Math.floor(rng() * nights) === 0;
      if (due) await postEncounterThrow(formation, { activity: "rest", night: true, nights, rng, day, ahead });
    }
  }
}
